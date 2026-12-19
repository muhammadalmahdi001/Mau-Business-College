// Dataset lifecycle for one learner: ingest (CSV text, JSON records or a synthetic generator), strict size limits,
// content fingerprints and automatic versioning when the same name is uploaded again, paged preview, profiling,
// and non-destructive derivation (drop / filter / dedupe / sample / transform) that always creates a new dataset.
import { Frame, frameFromCsv, frameFromRecords, profileFrame, DataError } from "./dataset.mjs";
import { generate, GENERATORS } from "./synth.mjs";
import { Rng } from "./rng.mjs";
import { shortId } from "./codec.mjs";
import { mean, std, minMax } from "./linalg.mjs";
import { HttpError } from "../_common/http.mjs";

const NAME_RE = /^[\p{L}\p{N} _.\-()]{1,80}$/u;

export class DatasetService {
  constructor({ store, cfg, audit }) {
    this.store = store;
    this.cfg = cfg;
    this.audit = audit;
    this.cache = new Map();
  }

  meta(userId) {
    return this.store.coll(userId, "dataset-meta");
  }
  data(userId) {
    return this.store.coll(userId, "datasets", { gz: true });
  }

  cacheKey(userId, id) {
    return `${userId}/${id}`;
  }

  list(user) {
    return this.meta(user.id)
      .list()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getMeta(user, id) {
    const m = this.meta(user.id).get(id);
    if (!m) throw new HttpError(404, "Dataset not found");
    return { id, ...m };
  }

  frame(user, id) {
    const key = this.cacheKey(user.id, id);
    if (this.cache.has(key)) {
      const f = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, f);
      return f;
    }
    const raw = this.data(user.id).get(id);
    if (!raw) throw new HttpError(404, "Dataset not found");
    const f = Frame.fromJSON(raw);
    this.cache.set(key, f);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return f;
  }

  validateFrame(frame, limits) {
    if (frame.nrows < 2) throw new DataError("A dataset needs at least 2 rows");
    if (frame.nrows > limits.maxRows)
      throw new DataError(`The dataset has ${frame.nrows} rows; your limit is ${limits.maxRows}.`);
    if (frame.ncols > limits.maxCols)
      throw new DataError(
        `The dataset has ${frame.ncols} columns; your limit is ${limits.maxCols}.`,
      );
  }

  create(
    user,
    limits,
    {
      name,
      csv,
      records,
      synth,
      target = null,
      task = null,
      description = "",
      delimiter = null,
      source = null,
      parent = null,
      frame = null,
    },
  ) {
    if (!name || !NAME_RE.test(String(name).trim()))
      throw new HttpError(
        400,
        "Give the dataset a name (letters, digits, spaces, dots, dashes; up to 80 characters)",
      );
    const existing = this.meta(user.id).list();
    if (existing.length >= limits.maxDatasets)
      throw new HttpError(
        409,
        `You can keep at most ${limits.maxDatasets} datasets. Delete one first.`,
      );
    let f = frame;
    let origin = source;
    let meta = {};
    if (!f && synth) {
      const g = generate(synth.kind, synth.params || {});
      f = g.frame;
      origin = origin || { type: "synthetic", kind: synth.kind, params: synth.params || {} };
      meta = { target: target || g.target, task: task || g.task };
    } else if (!f && typeof csv === "string") {
      if (csv.length > this.cfg.maxDatasetMb * 1048576)
        throw new DataError(`The CSV is larger than ${this.cfg.maxDatasetMb} MB`);
      f = frameFromCsv(csv, { delimiter, maxRows: limits.maxRows, maxCols: limits.maxCols });
      origin = origin || {
        type: "csv",
        bytes: csv.length,
        delimiter: f.meta?.delimiter,
        raggedRows: f.meta?.raggedRows || 0,
      };
    } else if (!f && Array.isArray(records)) {
      f = frameFromRecords(records, { maxCols: limits.maxCols });
      origin = origin || { type: "records" };
    }
    if (!f)
      throw new DataError(
        "Provide one of: csv (text), records (array of objects) or synth ({ kind, params })",
      );
    this.validateFrame(f, limits);
    if (target && !f.has(target))
      throw new DataError(`The target column "${target}" does not exist`, { columns: f.names });
    const fingerprint = f.fingerprint();
    const sameName = existing.filter((m) => m.name === String(name).trim());
    const version = sameName.length ? Math.max(...sameName.map((m) => m.version || 1)) + 1 : 1;
    if (sameName.some((m) => m.fingerprint === fingerprint)) {
      const dup = sameName.find((m) => m.fingerprint === fingerprint);
      throw new HttpError(
        409,
        `This exact data is already stored as "${dup.name}" v${dup.version}`,
        { id: dup.id },
      );
    }
    const id = `ds_${shortId(5)}`;
    const json = f.toJSON();
    const approx = JSON.stringify(json).length / 5;
    this.store.assertQuota(user.id, approx, limits.quotaMb);
    const bytes = this.data(user.id).put(id, json);
    const record = {
      name: String(name).trim(),
      description: String(description).slice(0, 500),
      version,
      rows: f.nrows,
      cols: f.ncols,
      schema: f.schema(),
      fingerprint,
      bytes,
      target: meta.target || target,
      task: meta.task || task,
      source: origin,
      parent,
      createdAt: new Date().toISOString(),
    };
    this.meta(user.id).put(id, record);
    this.store.invalidate(user.id);
    this.audit.write(user.id, "dataset.create", id, {
      name: record.name,
      version,
      rows: f.nrows,
      cols: f.ncols,
    });
    return { id, ...record };
  }

  update(user, id, patch) {
    const m = this.getMeta(user, id);
    const { id: _i, ...rest } = m;
    if (patch.name !== undefined) {
      if (!NAME_RE.test(String(patch.name).trim())) throw new HttpError(400, "Invalid name");
      rest.name = String(patch.name).trim();
    }
    if (patch.description !== undefined) rest.description = String(patch.description).slice(0, 500);
    if (patch.target !== undefined) {
      if (patch.target !== null && !rest.schema.some((c) => c.name === patch.target))
        throw new DataError(`Unknown column "${patch.target}"`);
      rest.target = patch.target;
    }
    if (patch.task !== undefined) {
      if (![null, "classification", "regression", "clustering", "forecasting"].includes(patch.task))
        throw new DataError("Invalid task");
      rest.task = patch.task;
    }
    this.meta(user.id).put(id, rest);
    return { id, ...rest };
  }

  remove(user, id) {
    this.getMeta(user, id);
    this.data(user.id).del(id);
    this.meta(user.id).del(id);
    this.cache.delete(this.cacheKey(user.id, id));
    this.store.invalidate(user.id);
    this.audit.write(user.id, "dataset.delete", id);
    return { deleted: id };
  }

  preview(user, id, { offset = 0, limit = 50 } = {}) {
    const f = this.frame(user, id);
    const lim = Math.min(500, Math.max(1, limit));
    return {
      id,
      total: f.nrows,
      offset,
      columns: f.schema(),
      rows: f.records(lim, Math.max(0, offset)),
    };
  }

  profile(user, id, { target = null } = {}) {
    const m = this.getMeta(user, id);
    const f = this.frame(user, id);
    return { id, name: m.name, ...profileFrame(f, { target: target || m.target }) };
  }

  // Non-destructive transformations; the result is stored as a new dataset that remembers its parent.
  derive(user, limits, id, { name, ops = [] }) {
    const m = this.getMeta(user, id);
    let f = this.frame(user, id);
    if (!Array.isArray(ops) || !ops.length || ops.length > 20)
      throw new DataError("Provide between 1 and 20 operations");
    const applied = [];
    for (const op of ops) {
      f = this.applyOp(f, op);
      applied.push(op.op);
    }
    return this.create(user, limits, {
      name: name || `${m.name} (derived)`,
      frame: f,
      target: m.target && f.has(m.target) ? m.target : null,
      task: m.task,
      source: { type: "derived", from: id, ops },
      parent: id,
    });
  }

  applyOp(f, op) {
    const col = (n) => f.col(n);
    switch (op.op) {
      case "drop":
        return f.drop(op.columns || []);
      case "keep":
        return f.select(op.columns || []);
      case "rename": {
        const c = col(op.from);
        return new Frame(f.columns.map((x) => (x === c ? { ...x, name: String(op.to) } : x)));
      }
      case "dedupe": {
        const seen = new Set();
        const keep = [];
        for (let i = 0; i < f.nrows; i++) {
          const k = f.columns.map((c) => c.values[i]).join("\u0001");
          if (!seen.has(k)) {
            seen.add(k);
            keep.push(i);
          }
        }
        return f.take(keep);
      }
      case "dropna": {
        const cols = (op.columns && op.columns.length ? op.columns : f.names).map(col);
        const keep = [];
        for (let i = 0; i < f.nrows; i++) if (cols.every((c) => c.values[i] !== null)) keep.push(i);
        return f.take(keep);
      }
      case "sample": {
        const n = Math.min(f.nrows, Math.max(2, Number(op.n) || 0));
        return f.take(
          new Rng(String(op.seed ?? "sample")).sample(f.nrows, n).sort((a, b) => a - b),
        );
      }
      case "filter": {
        const c = col(op.column);
        const v = op.value;
        const test = {
          ">": (x) => x !== null && x > v,
          "<": (x) => x !== null && x < v,
          ">=": (x) => x !== null && x >= v,
          "<=": (x) => x !== null && x <= v,
          "==": (x) => String(x) === String(v),
          "!=": (x) => String(x) !== String(v),
          in: (x) => Array.isArray(v) && v.map(String).includes(String(x)),
          notnull: (x) => x !== null,
          isnull: (x) => x === null,
        }[op.cmp];
        if (!test)
          throw new DataError("filter cmp must be one of > < >= <= == != in notnull isnull");
        const keep = [];
        for (let i = 0; i < f.nrows; i++) if (test(c.values[i])) keep.push(i);
        if (keep.length < 2) throw new DataError("The filter would leave fewer than 2 rows");
        return f.take(keep);
      }
      case "impute": {
        const c = col(op.column);
        const present = c.values.filter((x) => x !== null);
        if (!present.length)
          throw new DataError(`Column "${op.column}" has no values to impute from`);
        let fill;
        if (c.type === "numeric") {
          const s = Float64Array.from(present).sort();
          fill =
            op.strategy === "mean"
              ? mean(present)
              : op.strategy === "constant"
                ? Number(op.value)
                : s[Math.floor((s.length - 1) / 2)];
        } else {
          const counts = new Map();
          for (const x of present) counts.set(x, (counts.get(x) || 0) + 1);
          fill =
            op.strategy === "constant"
              ? String(op.value)
              : [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        }
        return f.withColumn({ ...c, values: c.values.map((x) => (x === null ? fill : x)) });
      }
      case "transform": {
        const c = col(op.column);
        if (c.type !== "numeric") throw new DataError("transform needs a numeric column");
        const present = c.values.filter((x) => x !== null);
        const [lo, hi] = minMax(present);
        const mu = mean(present);
        const sd = std(present) || 1;
        const fn = {
          log1p: (x) => Math.log1p(Math.max(x, -0.999999)),
          sqrt: (x) => Math.sqrt(Math.max(0, x)),
          abs: Math.abs,
          square: (x) => x * x,
          zscore: (x) => (x - mu) / sd,
          minmax: (x) => (hi > lo ? (x - lo) / (hi - lo) : 0),
          reciprocal: (x) => (x === 0 ? null : 1 / x),
        }[op.fn];
        if (!fn)
          throw new DataError(
            "transform fn must be one of log1p sqrt abs square zscore minmax reciprocal",
          );
        const out = c.values.map((x) => (x === null ? null : fn(x)));
        return f.withColumn({ name: op.into || c.name, type: "numeric", values: out });
      }
      default:
        throw new DataError(`Unknown operation "${op.op}"`);
    }
  }

  generators() {
    return Object.entries(GENERATORS).map(([kind, g]) => ({
      kind,
      task: g.task,
      target: g.target,
      description: g.description,
      limits: g.limits,
    }));
  }
}
