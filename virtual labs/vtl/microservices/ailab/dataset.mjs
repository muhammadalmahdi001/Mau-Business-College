// Datasets: RFC-4180 CSV parsing, type inference, typed column frames, deep profiling (distributions,
// missingness, correlations, target association, leakage and quality warnings) and every kind of split.
import { Rng } from "./rng.mjs";
import {
  mean,
  std,
  quantileSorted,
  skewness,
  kurtosis,
  pearson,
  spearman,
  histogram,
  minMax,
  round,
} from "./linalg.mjs";
import { hashOf } from "./codec.mjs";

export class DataError extends Error {
  constructor(message, details) {
    super(message);
    this.status = 422;
    this.details = details;
  }
}

const MISSING = new Set([
  "",
  "na",
  "n/a",
  "nan",
  "null",
  "none",
  "?",
  "-",
  "--",
  "missing",
  "#n/a",
]);
export const isMissingToken = (v) =>
  v === null ||
  v === undefined ||
  (typeof v === "string" && MISSING.has(v.trim().toLowerCase())) ||
  (typeof v === "number" && Number.isNaN(v));

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------
export function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 8).join("\n");
  let best = ",";
  let bestCount = -1;
  for (const d of [",", ";", "\t", "|"]) {
    const counts = sample
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(d).length - 1);
    const consistent = counts.length && counts.every((c) => c === counts[0]) ? counts[0] : 0;
    if (consistent > bestCount) {
      bestCount = consistent;
      best = d;
    }
  }
  return best;
}

export function parseCsv(text, { delimiter = null, maxRows = Infinity, maxCols = Infinity } = {}) {
  const src = String(text).replace(/^\uFEFF/, "");
  const delim = delimiter || detectDelimiter(src);
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
    if (rows.length > maxRows + 1)
      throw new DataError(`The file has more than ${maxRows} data rows`);
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      i++;
      continue;
    }
    if (ch === delim) {
      pushField();
      i++;
      continue;
    }
    if (ch === "\r") {
      i++;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  if (quoted) throw new DataError("Unterminated quoted field in CSV");
  if (field !== "" || row.length) pushRow();
  if (!rows.length) throw new DataError("The CSV is empty");
  const header = rows.shift().map((h, k) => h.trim() || `column_${k + 1}`);
  if (header.length > maxCols)
    throw new DataError(`The file has ${header.length} columns; the limit is ${maxCols}`);
  const seen = new Map();
  const names = header.map((h) => {
    const n = seen.get(h) || 0;
    seen.set(h, n + 1);
    return n ? `${h}_${n + 1}` : h;
  });
  const ragged = rows.filter((r) => r.length !== names.length).length;
  const body = rows.map((r) => (r.length === names.length ? r : names.map((_, k) => r[k] ?? "")));
  return { header: names, rows: body, delimiter: delim, raggedRows: ragged };
}

// ---------------------------------------------------------------------------------------------
// Type inference
// ---------------------------------------------------------------------------------------------
const TRUE_SET = new Set(["true", "yes", "y", "t"]);
const FALSE_SET = new Set(["false", "no", "n", "f"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function inferColumn(name, raw, { categoricalMaxUnique = 30, textMinAvgLength = 40 } = {}) {
  const present = raw.filter((v) => !isMissingToken(v));
  const missing = raw.length - present.length;
  if (!present.length) return { name, type: "categorical", values: raw.map(() => null), missing };
  const str = present.map((v) => String(v).trim());
  const numeric = str.every(
    (s) => s !== "" && Number.isFinite(Number(s.replace(/,(?=\d{3}\b)/g, ""))),
  );
  if (numeric && !(str.every((s) => /^[01]$/.test(s)) && new Set(str).size <= 2 && false)) {
    return {
      name,
      type: "numeric",
      values: raw.map((v) =>
        isMissingToken(v)
          ? null
          : Number(
              String(v)
                .trim()
                .replace(/,(?=\d{3}\b)/g, ""),
            ),
      ),
      missing,
    };
  }
  const lower = str.map((s) => s.toLowerCase());
  if (lower.every((s) => TRUE_SET.has(s) || FALSE_SET.has(s)) && new Set(lower).size <= 2) {
    return {
      name,
      type: "boolean",
      values: raw.map((v) =>
        isMissingToken(v) ? null : TRUE_SET.has(String(v).trim().toLowerCase()) ? 1 : 0,
      ),
      missing,
    };
  }
  if (str.every((s) => DATE_RE.test(s))) {
    return {
      name,
      type: "datetime",
      values: raw.map((v) => (isMissingToken(v) ? null : Date.parse(String(v).trim()))),
      missing,
    };
  }
  const unique = new Set(str);
  const avgLen = str.reduce((s, v) => s + v.length, 0) / str.length;
  const type =
    unique.size > categoricalMaxUnique &&
    (avgLen >= textMinAvgLength || unique.size > present.length * 0.5)
      ? "text"
      : "categorical";
  return {
    name,
    type,
    values: raw.map((v) => (isMissingToken(v) ? null : String(v).trim())),
    missing,
  };
}

// ---------------------------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------------------------
export class Frame {
  constructor(columns) {
    this.columns = columns;
    this.nrows = columns.length ? columns[0].values.length : 0;
    this.byName = new Map(columns.map((c) => [c.name, c]));
    for (const c of columns)
      if (c.values.length !== this.nrows)
        throw new DataError(
          `Column ${c.name} has ${c.values.length} values; expected ${this.nrows}`,
        );
  }

  get names() {
    return this.columns.map((c) => c.name);
  }
  get ncols() {
    return this.columns.length;
  }

  col(name) {
    const c = this.byName.get(name);
    if (!c) throw new DataError(`Unknown column "${name}"`, { available: this.names });
    return c;
  }

  has(name) {
    return this.byName.has(name);
  }

  select(names) {
    return new Frame(names.map((n) => this.col(n)));
  }

  take(indices) {
    return new Frame(
      this.columns.map((c) => ({
        ...c,
        values: Array.from(indices, (i) => c.values[i]),
        missing: undefined,
      })),
    );
  }

  withColumn(col) {
    const rest = this.columns.filter((c) => c.name !== col.name);
    return new Frame([...rest, col]);
  }

  drop(names) {
    const s = new Set(names);
    return new Frame(this.columns.filter((c) => !s.has(c.name)));
  }

  records(limit = Infinity, from = 0) {
    const out = [];
    const end = Math.min(this.nrows, from + limit);
    for (let i = from; i < end; i++) {
      const r = {};
      for (const c of this.columns) r[c.name] = c.values[i];
      out.push(r);
    }
    return out;
  }

  schema() {
    return this.columns.map((c) => ({ name: c.name, type: c.type }));
  }

  toCsv() {
    const esc = (v) =>
      v === null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    return [
      this.names.join(","),
      ...Array.from({ length: this.nrows }, (_, i) =>
        this.columns.map((c) => esc(c.values[i])).join(","),
      ),
    ].join("\n");
  }

  fingerprint() {
    return hashOf({ s: this.schema(), n: this.nrows, v: this.columns.map((c) => c.values) });
  }

  toJSON() {
    return { columns: this.columns.map((c) => ({ name: c.name, type: c.type, values: c.values })) };
  }

  static fromJSON(j) {
    return new Frame(j.columns.map((c) => ({ name: c.name, type: c.type, values: c.values })));
  }
}

export function frameFromCsv(text, opts = {}) {
  const { header, rows, delimiter, raggedRows } = parseCsv(text, opts);
  const columns = header.map((name, j) =>
    inferColumn(
      name,
      rows.map((r) => r[j]),
      opts,
    ),
  );
  const f = new Frame(columns);
  f.meta = { delimiter, raggedRows };
  return f;
}

export function frameFromRecords(records, { maxCols = Infinity } = {}) {
  if (!Array.isArray(records) || !records.length)
    throw new DataError("Provide a non-empty array of records");
  const names = [];
  const seen = new Set();
  for (const r of records.slice(0, 2000))
    for (const k of Object.keys(r))
      if (!seen.has(k)) {
        seen.add(k);
        names.push(k);
      }
  if (names.length > maxCols)
    throw new DataError(`The data has ${names.length} columns; the limit is ${maxCols}`);
  const columns = names.map((name) =>
    inferColumn(
      name,
      records.map((r) =>
        r[name] === undefined
          ? null
          : typeof r[name] === "boolean"
            ? r[name]
              ? "true"
              : "false"
            : r[name],
      ),
    ),
  );
  return new Frame(columns);
}

export function frameFromMatrix(
  X,
  y = null,
  { names = null, targetName = "target", targetType = "categorical" } = {},
) {
  const d = X[0].length;
  const cols = Array.from({ length: d }, (_, j) => ({
    name: names?.[j] || `x${j + 1}`,
    type: "numeric",
    values: X.map((r) => r[j]),
  }));
  if (y)
    cols.push({
      name: targetName,
      type: targetType,
      values: Array.from(y, (v) => (targetType === "categorical" ? String(v) : v)),
    });
  return new Frame(cols);
}

// ---------------------------------------------------------------------------------------------
// Profiling
// ---------------------------------------------------------------------------------------------
function numericSummary(values) {
  const v = values.filter((x) => x !== null && Number.isFinite(x));
  if (!v.length) return { count: 0 };
  const sorted = Float64Array.from(v).sort();
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;
  const m = mean(v);
  const s = std(v);
  const outIqr = v.filter((x) => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr).length;
  const outZ = s > 0 ? v.filter((x) => Math.abs((x - m) / s) > 3).length : 0;
  const [lo, hi] = minMax(v);
  const h = histogram(v, Math.min(20, Math.max(5, Math.ceil(Math.sqrt(v.length)))));
  return {
    count: v.length,
    mean: m,
    std: s,
    min: lo,
    q05: quantileSorted(sorted, 0.05),
    q25: q1,
    median: quantileSorted(sorted, 0.5),
    q75: q3,
    q95: quantileSorted(sorted, 0.95),
    max: hi,
    skewness: skewness(v),
    excessKurtosis: kurtosis(v),
    zeros: v.filter((x) => x === 0).length,
    negatives: v.filter((x) => x < 0).length,
    outliersIQR: outIqr,
    outliersZ3: outZ,
    histogram: h,
  };
}

function categoricalSummary(values, top = 12) {
  const counts = new Map();
  let n = 0;
  for (const v of values) {
    if (v === null) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
    n++;
  }
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const entropy = entries.reduce((s, [, c]) => s - (c / n) * Math.log2(c / n), 0);
  return {
    count: n,
    unique: counts.size,
    top: entries.slice(0, top).map(([value, count]) => ({ value, count, share: count / n })),
    entropyBits: entropy,
    normalizedEntropy: counts.size > 1 ? entropy / Math.log2(counts.size) : 0,
    rare: entries.filter(([, c]) => c / n < 0.01).length,
  };
}

// Mutual information (bits) between two discretised variables.
export function mutualInformation(a, b) {
  const n = a.length;
  const ca = new Map();
  const cb = new Map();
  const cab = new Map();
  for (let i = 0; i < n; i++) {
    const x = String(a[i]);
    const y = String(b[i]);
    ca.set(x, (ca.get(x) || 0) + 1);
    cb.set(y, (cb.get(y) || 0) + 1);
    const k = `${x}\u0001${y}`;
    cab.set(k, (cab.get(k) || 0) + 1);
  }
  let mi = 0;
  for (const [k, c] of cab) {
    const [x, y] = k.split("\u0001");
    mi += (c / n) * Math.log2((c * n) / (ca.get(x) * cb.get(y)));
  }
  return Math.max(0, mi);
}

export function discretize(col, bins = 10) {
  if (col.type !== "numeric") return col.values.map((v) => (v === null ? "∅" : String(v)));
  const v = col.values.filter((x) => x !== null);
  if (!v.length) return col.values.map(() => "∅");
  const sorted = Float64Array.from(v).sort();
  const edges = Array.from({ length: bins - 1 }, (_, i) => quantileSorted(sorted, (i + 1) / bins));
  return col.values.map((x) => {
    if (x === null) return "∅";
    let b = 0;
    while (b < edges.length && x > edges[b]) b++;
    return `b${b}`;
  });
}

function correlationRatio(catValues, numValues) {
  const groups = new Map();
  const all = [];
  catValues.forEach((c, i) => {
    if (c === null || numValues[i] === null) return;
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(numValues[i]);
    all.push(numValues[i]);
  });
  if (all.length < 3 || groups.size < 2) return 0;
  const m = mean(all);
  const total = all.reduce((s, x) => s + (x - m) ** 2, 0);
  if (!total) return 0;
  let between = 0;
  for (const g of groups.values()) between += g.length * (mean(g) - m) ** 2;
  return Math.sqrt(between / total);
}

export function profileFrame(frame, { target = null, maxCorrCols = 40 } = {}) {
  const columns = frame.columns.map((c) => {
    const missing = c.values.filter((v) => v === null).length;
    const base = {
      name: c.name,
      type: c.type,
      missing,
      missingPct: round((100 * missing) / (frame.nrows || 1), 2),
      unique: new Set(c.values.filter((v) => v !== null)).size,
    };
    if (c.type === "numeric" || c.type === "datetime")
      return { ...base, stats: numericSummary(c.values) };
    if (c.type === "boolean")
      return {
        ...base,
        stats: {
          ...categoricalSummary(c.values.map((v) => (v === null ? null : v ? "true" : "false"))),
        },
      };
    return { ...base, stats: categoricalSummary(c.values) };
  });

  const numericCols = frame.columns.filter((c) => c.type === "numeric").slice(0, maxCorrCols);
  const corr = {
    names: numericCols.map((c) => c.name),
    pearson: [],
    spearman: [],
    strongPairs: [],
  };
  for (let i = 0; i < numericCols.length; i++) {
    corr.pearson.push([]);
    corr.spearman.push([]);
    for (let j = 0; j < numericCols.length; j++) {
      if (j < i) {
        corr.pearson[i].push(corr.pearson[j][i]);
        corr.spearman[i].push(corr.spearman[j][i]);
        continue;
      }
      const idx = [];
      for (let r = 0; r < frame.nrows; r++)
        if (numericCols[i].values[r] !== null && numericCols[j].values[r] !== null) idx.push(r);
      const a = idx.map((r) => numericCols[i].values[r]);
      const b = idx.map((r) => numericCols[j].values[r]);
      const p = i === j ? 1 : idx.length > 2 ? pearson(a, b) : 0;
      const s = i === j ? 1 : idx.length > 2 ? spearman(a, b) : 0;
      corr.pearson[i].push(round(p, 4));
      corr.spearman[i].push(round(s, 4));
      if (i < j && Math.abs(p) >= 0.85)
        corr.strongPairs.push({
          a: numericCols[i].name,
          b: numericCols[j].name,
          pearson: round(p, 3),
        });
    }
  }

  const warnings = [];
  const tcol = target && frame.has(target) ? frame.col(target) : null;
  let association = null;
  if (tcol) {
    const tDisc = discretize(tcol, 8);
    association = frame.columns
      .filter((c) => c.name !== target)
      .map((c) => {
        const mi = mutualInformation(discretize(c, 8), tDisc);
        const out = { column: c.name, mutualInfoBits: round(mi, 4) };
        if (tcol.type === "numeric" && c.type === "numeric") {
          const idx = [];
          for (let r = 0; r < frame.nrows; r++)
            if (c.values[r] !== null && tcol.values[r] !== null) idx.push(r);
          out.pearson =
            idx.length > 2
              ? round(
                  pearson(
                    idx.map((r) => c.values[r]),
                    idx.map((r) => tcol.values[r]),
                  ),
                  4,
                )
              : null;
        } else if (tcol.type === "numeric" && c.type === "categorical")
          out.correlationRatio = round(correlationRatio(c.values, tcol.values), 4);
        else if (c.type === "numeric" && tcol.type !== "numeric")
          out.correlationRatio = round(correlationRatio(tcol.values, c.values), 4);
        return out;
      })
      .sort((a, b) => b.mutualInfoBits - a.mutualInfoBits);
    const tEntropy = mutualInformation(tDisc, tDisc);
    for (const a of association) {
      if (tEntropy > 0 && a.mutualInfoBits / tEntropy > 0.97)
        warnings.push({
          level: "high",
          code: "possible_leakage",
          column: a.column,
          message: `"${a.column}" carries almost all of the information in "${target}" (${round(a.mutualInfoBits / tEntropy, 3)} of its entropy). If it is only known after the outcome, remove it before training.`,
        });
    }
    if (tcol.type !== "numeric") {
      const s = categoricalSummary(tcol.values);
      if (s.top.length >= 2 && s.top[0].share > 0.85)
        warnings.push({
          level: "medium",
          code: "class_imbalance",
          column: target,
          message: `The majority class "${s.top[0].value}" is ${round(100 * s.top[0].share, 1)}% of the rows; accuracy will be misleading. Use balanced accuracy, F1 or AUC and consider class weights.`,
        });
      if (tcol.values.some((v) => v === null))
        warnings.push({
          level: "high",
          code: "missing_target",
          column: target,
          message: `${tcol.values.filter((v) => v === null).length} rows have no target value and cannot be used for supervised training.`,
        });
    }
  }
  for (const c of columns) {
    if (c.unique <= 1 && frame.nrows > 1)
      warnings.push({
        level: "low",
        code: "constant_column",
        column: c.name,
        message: `"${c.name}" has a single value and carries no information.`,
      });
    if (c.missingPct > 40)
      warnings.push({
        level: "medium",
        code: "mostly_missing",
        column: c.name,
        message: `"${c.name}" is ${c.missingPct}% missing.`,
      });
    if (c.type === "categorical" && c.unique > 0.9 * frame.nrows && frame.nrows > 20)
      warnings.push({
        level: "medium",
        code: "id_like",
        column: c.name,
        message: `"${c.name}" looks like an identifier (almost every value is unique); exclude it from the features.`,
      });
    if (c.type === "numeric" && c.stats.count && c.stats.outliersIQR / c.stats.count > 0.05)
      warnings.push({
        level: "low",
        code: "outliers",
        column: c.name,
        message: `${c.stats.outliersIQR} values of "${c.name}" lie outside 1.5 IQR; consider robust scaling or clipping.`,
      });
    if (c.type === "numeric" && Math.abs(c.stats.skewness || 0) > 2)
      warnings.push({
        level: "low",
        code: "skewed",
        column: c.name,
        message: `"${c.name}" is strongly skewed (${round(c.stats.skewness, 2)}); a log or power transform may help linear models.`,
      });
  }
  for (const p of corr.strongPairs)
    warnings.push({
      level: "low",
      code: "collinear",
      column: `${p.a},${p.b}`,
      message: `"${p.a}" and "${p.b}" are strongly correlated (r = ${p.pearson}); linear model coefficients will be unstable.`,
    });

  const seen = new Set();
  let duplicates = 0;
  for (let i = 0; i < frame.nrows; i++) {
    const key = frame.columns.map((c) => c.values[i]).join("\u0001");
    if (seen.has(key)) duplicates++;
    else seen.add(key);
  }
  if (duplicates)
    warnings.push({
      level: "medium",
      code: "duplicate_rows",
      column: "*",
      message: `${duplicates} duplicate rows; duplicates that straddle a train/test split inflate scores.`,
    });

  return {
    rows: frame.nrows,
    cols: frame.ncols,
    duplicates,
    memoryEstimateKb: Math.round((frame.nrows * frame.ncols * 8) / 1024),
    columns,
    correlations: corr,
    targetAssociation: association,
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------
// Splitting
// ---------------------------------------------------------------------------------------------
export function trainTestSplit(
  n,
  { testSize = 0.2, stratify = null, rng = new Rng("split"), shuffle = true } = {},
) {
  if (n < 2) throw new DataError("Need at least 2 rows to split");
  const nTest = Math.max(1, Math.min(n - 1, Math.round(n * testSize)));
  if (!shuffle)
    return {
      train: Array.from({ length: n - nTest }, (_, i) => i),
      test: Array.from({ length: nTest }, (_, i) => n - nTest + i),
    };
  if (!stratify) {
    const p = Array.from(rng.permutation(n));
    return {
      train: p.slice(nTest).sort((a, b) => a - b),
      test: p.slice(0, nTest).sort((a, b) => a - b),
    };
  }
  const groups = new Map();
  stratify.forEach((s, i) => {
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(i);
  });
  const train = [];
  const test = [];
  for (const members of groups.values()) {
    rng.shuffle(members);
    const k = members.length < 2 ? 0 : Math.max(1, Math.round(members.length * testSize));
    test.push(...members.slice(0, k));
    train.push(...members.slice(k));
  }
  return { train: train.sort((a, b) => a - b), test: test.sort((a, b) => a - b) };
}

export function kFold(n, k = 5, { rng = new Rng("kfold"), shuffle = true } = {}) {
  if (k < 2 || k > n) throw new DataError(`k must be between 2 and ${n}`);
  const order = shuffle ? Array.from(rng.permutation(n)) : Array.from({ length: n }, (_, i) => i);
  const folds = Array.from({ length: k }, () => []);
  order.forEach((idx, pos) => folds[pos % k].push(idx));
  return folds.map((test, f) => ({
    fold: f,
    test: test.sort((a, b) => a - b),
    train: folds.flatMap((x, g) => (g === f ? [] : x)).sort((a, b) => a - b),
  }));
}

export function stratifiedKFold(labels, k = 5, { rng = new Rng("skfold"), shuffle = true } = {}) {
  const groups = new Map();
  labels.forEach((l, i) => {
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l).push(i);
  });
  for (const [l, m] of groups)
    if (m.length < k)
      throw new DataError(
        `Class "${l}" has only ${m.length} rows; stratified ${k}-fold needs at least ${k} per class. Lower k or merge rare classes.`,
      );
  const folds = Array.from({ length: k }, () => []);
  let offset = 0;
  for (const members of groups.values()) {
    if (shuffle) rng.shuffle(members);
    members.forEach((idx, pos) => folds[(pos + offset) % k].push(idx));
    offset += members.length;
  }
  return folds.map((test, f) => ({
    fold: f,
    test: test.sort((a, b) => a - b),
    train: folds.flatMap((x, g) => (g === f ? [] : x)).sort((a, b) => a - b),
  }));
}

export function repeatedKFold(n, k, repeats, { rng = new Rng("rkfold"), labels = null } = {}) {
  const out = [];
  for (let r = 0; r < repeats; r++) {
    const sub = rng.fork(`rep${r}`);
    const folds = labels ? stratifiedKFold(labels, k, { rng: sub }) : kFold(n, k, { rng: sub });
    for (const f of folds) out.push({ ...f, repeat: r });
  }
  return out;
}

// Whole groups are held out together (e.g. all rows of one student), preventing group leakage.
export function groupKFold(groups, k = 5) {
  const sizes = new Map();
  groups.forEach((g) => sizes.set(g, (sizes.get(g) || 0) + 1));
  if (sizes.size < k)
    throw new DataError(`Only ${sizes.size} groups; need at least ${k} for ${k}-fold`);
  const order = [...sizes.entries()].sort((a, b) => b[1] - a[1]);
  const load = new Array(k).fill(0);
  const assign = new Map();
  for (const [g, size] of order) {
    const f = load.indexOf(Math.min(...load));
    assign.set(g, f);
    load[f] += size;
  }
  return Array.from({ length: k }, (_, f) => ({
    fold: f,
    test: groups.flatMap((g, i) => (assign.get(g) === f ? [i] : [])),
    train: groups.flatMap((g, i) => (assign.get(g) !== f ? [i] : [])),
  }));
}

// Expanding-window splits that never train on the future.
export function timeSeriesSplit(n, k = 5, { testSize = null, gap = 0 } = {}) {
  const size = testSize || Math.floor(n / (k + 1));
  if (size < 1) throw new DataError("Series too short for this many splits");
  const out = [];
  for (let f = 0; f < k; f++) {
    const testStart = n - (k - f) * size;
    const trainEnd = testStart - gap;
    if (trainEnd < 2) continue;
    out.push({
      fold: f,
      train: Array.from({ length: trainEnd }, (_, i) => i),
      test: Array.from({ length: Math.min(size, n - testStart) }, (_, i) => testStart + i),
    });
  }
  if (!out.length) throw new DataError("Series too short for this many splits");
  return out;
}

// Three-way split by fractions.
export function threeWaySplit(
  n,
  { valSize = 0.15, testSize = 0.15, stratify = null, rng = new Rng("split3") } = {},
) {
  const outer = trainTestSplit(n, { testSize, stratify, rng });
  const innerLabels = stratify ? outer.train.map((i) => stratify[i]) : null;
  const inner = trainTestSplit(outer.train.length, {
    testSize: valSize / (1 - testSize),
    stratify: innerLabels,
    rng,
  });
  return {
    train: inner.train.map((i) => outer.train[i]),
    validation: inner.test.map((i) => outer.train[i]),
    test: outer.test,
  };
}

// Detect rows that appear in more than one partition (a common source of inflated scores).
export function leakageBetween(frame, partitions) {
  const key = (i) => frame.columns.map((c) => c.values[i]).join("\u0001");
  const owner = new Map();
  const leaks = [];
  for (const [name, idx] of Object.entries(partitions)) {
    for (const i of idx) {
      const k = key(i);
      if (owner.has(k) && owner.get(k) !== name)
        leaks.push({ row: i, between: [owner.get(k), name] });
      else owner.set(k, name);
    }
  }
  return leaks;
}
