// Model registry. A model name has numbered immutable versions; each version carries its servable bundle (estimator
// + design plan + class labels + calibrators / thresholds), the metrics it was approved on, its lineage (dataset
// fingerprint, run, parameters) and an integrity checksum that is re-verified whenever the bundle is loaded from disk.
// Stages: none -> staging -> production -> archived. Exactly one version of a model is in production.
import { hashOf } from "./codec.mjs";
import { loadServable } from "./automl.mjs";
import { HttpError } from "../_common/http.mjs";
import { round } from "./linalg.mjs";

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;
export const STAGES = ["none", "staging", "production", "archived"];

export class ModelRegistry {
  constructor({ store, cfg, audit, hub }) {
    Object.assign(this, { store, cfg, audit, hub });
    this.cache = new Map();
  }

  metaColl(ownerId) {
    return this.store.coll(ownerId, "model-meta");
  }
  dataColl(ownerId) {
    return this.store.coll(ownerId, "models", { gz: true });
  }
  key(name, version) {
    return `${name}__v${version}`;
  }

  list(ownerId) {
    return this.metaColl(ownerId)
      .list()
      .map((m) => summarize({ ...m, name: m.id }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(ownerId, name) {
    const m = this.metaColl(ownerId).get(name);
    if (!m) throw new HttpError(404, `Model "${name}" not found`);
    return { name, ...m };
  }

  register(
    user,
    limits,
    {
      name,
      bundle,
      runId = null,
      datasetId = null,
      datasetFingerprint = null,
      metrics = {},
      params = {},
      algorithm = null,
      notes = "",
      tags = [],
    },
  ) {
    if (!NAME_RE.test(String(name)))
      throw new HttpError(
        400,
        "Model names start with a letter or digit and may contain letters, digits, dots, dashes and underscores (max 48)",
      );
    if (!bundle?.estimator || !bundle?.plan)
      throw new HttpError(400, "A model bundle needs an estimator and a design plan");
    const existing = this.metaColl(user.id).get(name);
    if (!existing && this.metaColl(user.id).ids().length >= limits.maxModels)
      throw new HttpError(
        409,
        `You can keep at most ${limits.maxModels} models. Delete one first.`,
      );
    const version = existing ? Math.max(...existing.versions.map((v) => v.version)) + 1 : 1;
    const checksum = hashOf(bundle.estimator);
    const approx = JSON.stringify(bundle.estimator).length / 3;
    this.store.assertQuota(user.id, approx, limits.quotaMb);
    const bytes = this.dataColl(user.id).put(this.key(name, version), bundle);
    const entry = {
      version,
      createdAt: new Date().toISOString(),
      stage: "none",
      runId,
      datasetId,
      datasetFingerprint,
      algorithm: algorithm || bundle.estimator.algorithm,
      task: bundle.plan.task,
      metrics,
      params,
      checksum,
      bytes,
      notes: String(notes).slice(0, 1000),
      tags: (tags || []).slice(0, 8).map(String),
      featureCount: bundle.plan.featureNames.length,
      classes: bundle.plan.classes || null,
      history: [{ at: new Date().toISOString(), stage: "none", by: user.id, reason: "registered" }],
    };
    const meta = existing || { task: bundle.plan.task, createdAt: entry.createdAt, versions: [] };
    if (meta.task !== bundle.plan.task)
      throw new HttpError(
        409,
        `This model name holds ${meta.task} versions; use a new name for a ${bundle.plan.task} model`,
      );
    meta.versions.push(entry);
    meta.updatedAt = entry.createdAt;
    this.metaColl(user.id).put(name, meta);
    this.store.invalidate(user.id);
    this.audit.write(user.id, "model.register", `${name}@${version}`, {
      algorithm: entry.algorithm,
      checksum: checksum.slice(0, 12),
      bytes,
    });
    this.hub?.publish(`user:${user.id}`, "model.registered", { name, version });
    return { name, ...entry };
  }

  version(ownerId, name, version) {
    const m = this.get(ownerId, name);
    const v = m.versions.find((x) => x.version === Number(version));
    if (!v) throw new HttpError(404, `Version ${version} of "${name}" not found`);
    return v;
  }

  // Resolve { version } | { stage } | latest to a concrete version number.
  resolve(ownerId, name, { version = null, stage = null } = {}) {
    const m = this.get(ownerId, name);
    if (version !== null && version !== undefined) {
      this.version(ownerId, name, version);
      return Number(version);
    }
    if (stage) {
      const hit = [...m.versions].reverse().find((v) => v.stage === stage);
      if (!hit) throw new HttpError(404, `"${name}" has no version in stage "${stage}"`);
      return hit.version;
    }
    return Math.max(...m.versions.map((v) => v.version));
  }

  // Loads a servable model, verifying the stored checksum. The decoded estimator is cached per checksum.
  load(ownerId, name, version) {
    const v = this.version(ownerId, name, version);
    const ck = `${ownerId}/${name}/${v.checksum}`;
    if (this.cache.has(ck)) {
      const hit = this.cache.get(ck);
      this.cache.delete(ck);
      this.cache.set(ck, hit);
      return { ...hit, meta: v };
    }
    const bundle = this.dataColl(ownerId).get(this.key(name, version));
    if (!bundle) throw new HttpError(410, "The stored model file is missing");
    if (hashOf(bundle.estimator) !== v.checksum) {
      this.audit.write("system", "model.integrity_failure", `${name}@${version}`, {
        expected: v.checksum.slice(0, 12),
      });
      throw new HttpError(
        409,
        `Integrity check failed for ${name} v${version}: the stored model does not match its checksum and was not loaded.`,
      );
    }
    const loaded = { bundle, model: loadServable(bundle.estimator) };
    this.cache.set(ck, loaded);
    if (this.cache.size > this.cfg.servingCacheModels)
      this.cache.delete(this.cache.keys().next().value);
    return { ...loaded, meta: v };
  }

  rawBundle(ownerId, name, version) {
    this.version(ownerId, name, version);
    return this.dataColl(ownerId).get(this.key(name, version));
  }

  transition(user, name, version, stage, { reason = "", force = false } = {}) {
    if (!STAGES.includes(stage))
      throw new HttpError(400, `Stage must be one of: ${STAGES.join(", ")}`);
    const m = this.get(user.id, name);
    const v = m.versions.find((x) => x.version === Number(version));
    if (!v) throw new HttpError(404, `Version ${version} not found`);
    if (v.stage === stage) return { name, ...v };
    if (stage === "production") {
      if (!Object.keys(v.metrics || {}).length && !force)
        throw new HttpError(
          409,
          "Only versions with recorded evaluation metrics can go to production. Train through a job or pass force: true.",
        );
      if (v.stage === "archived" && !force)
        throw new HttpError(
          409,
          "Archived versions must be moved to staging first (or restored with force)",
        );
      for (const o of m.versions)
        if (o.stage === "production" && o.version !== v.version) {
          o.stage = "archived";
          o.history.push({
            at: new Date().toISOString(),
            stage: "archived",
            by: user.id,
            reason: `superseded by v${v.version}`,
          });
        }
    }
    v.stage = stage;
    v.history.push({
      at: new Date().toISOString(),
      stage,
      by: user.id,
      reason: String(reason).slice(0, 200),
    });
    m.updatedAt = new Date().toISOString();
    const { name: _n, ...rest } = m;
    this.metaColl(user.id).put(name, rest);
    this.audit.write(user.id, "model.stage", `${name}@${version}`, { stage, reason });
    this.hub?.publish(`model:${user.id}.${name}`, "stage", { version: v.version, stage });
    return { name, ...v };
  }

  annotate(user, name, version, { notes, tags }) {
    const m = this.get(user.id, name);
    const v = m.versions.find((x) => x.version === Number(version));
    if (!v) throw new HttpError(404, `Version ${version} not found`);
    if (notes !== undefined) v.notes = String(notes).slice(0, 1000);
    if (tags !== undefined) v.tags = (tags || []).slice(0, 8).map(String);
    const { name: _n, ...rest } = m;
    this.metaColl(user.id).put(name, rest);
    return { name, ...v };
  }

  remove(user, name, version = null, { force = false } = {}) {
    const m = this.get(user.id, name);
    const targets =
      version === null ? m.versions : m.versions.filter((v) => v.version === Number(version));
    if (!targets.length) throw new HttpError(404, "Version not found");
    if (targets.some((v) => v.stage === "production") && !force)
      throw new HttpError(
        409,
        "A version in production cannot be deleted. Archive it first, or pass force: true.",
      );
    for (const v of targets) {
      this.dataColl(user.id).del(this.key(name, v.version));
      for (const k of [...this.cache.keys()])
        if (k.includes(`/${name}/${v.checksum}`)) this.cache.delete(k);
    }
    const left = m.versions.filter((v) => !targets.includes(v));
    const { name: _n, ...rest } = m;
    if (left.length) this.metaColl(user.id).put(name, { ...rest, versions: left });
    else this.metaColl(user.id).del(name);
    this.store.invalidate(user.id);
    this.audit.write(user.id, "model.delete", version === null ? name : `${name}@${version}`, {
      versions: targets.map((v) => v.version),
    });
    return { deleted: targets.map((v) => v.version), remaining: left.length };
  }

  compare(ownerId, name, a, b) {
    const va = this.version(ownerId, name, a);
    const vb = this.version(ownerId, name, b);
    const keys = [...new Set([...Object.keys(va.metrics || {}), ...Object.keys(vb.metrics || {})])];
    const pkeys = [...new Set([...Object.keys(va.params || {}), ...Object.keys(vb.params || {})])];
    return {
      versions: [a, b].map(Number),
      algorithm: [va.algorithm, vb.algorithm],
      metrics: keys.map((k) => ({
        metric: k,
        a: va.metrics[k] ?? null,
        b: vb.metrics[k] ?? null,
        delta:
          typeof va.metrics[k] === "number" && typeof vb.metrics[k] === "number"
            ? vb.metrics[k] - va.metrics[k]
            : null,
      })),
      params: pkeys
        .filter((k) => JSON.stringify(va.params?.[k]) !== JSON.stringify(vb.params?.[k]))
        .map((k) => ({ param: k, a: va.params?.[k] ?? null, b: vb.params?.[k] ?? null })),
      sameDataset: !!va.datasetFingerprint && va.datasetFingerprint === vb.datasetFingerprint,
    };
  }

  lineage(ownerId, name, version) {
    const v = this.version(ownerId, name, version);
    const nodes = [
      {
        id: `model:${name}@${v.version}`,
        kind: "model",
        label: `${name} v${v.version}`,
        checksum: v.checksum.slice(0, 12),
      },
    ];
    const edges = [];
    if (v.runId) {
      nodes.push({ id: `run:${v.runId}`, kind: "run", label: v.runId });
      edges.push({ from: `run:${v.runId}`, to: nodes[0].id, label: "produced" });
    }
    if (v.datasetId) {
      nodes.push({
        id: `dataset:${v.datasetId}`,
        kind: "dataset",
        label: v.datasetId,
        fingerprint: v.datasetFingerprint?.slice(0, 12),
      });
      edges.push({
        from: `dataset:${v.datasetId}`,
        to: v.runId ? `run:${v.runId}` : nodes[0].id,
        label: "trained on",
      });
    }
    return { nodes, edges };
  }

  // A human-readable model card assembled from what the registry actually knows (no invented claims).
  card(ownerId, name, version) {
    const v = this.version(ownerId, name, version);
    const bundle = this.rawBundle(ownerId, name, version);
    const plan = bundle.plan;
    const explain = bundle.explain || {};
    const top = (explain.importance || []).slice(0, 8);
    return {
      model: `${name} v${v.version}`,
      task: v.task,
      algorithm: v.algorithm,
      stage: v.stage,
      createdAt: v.createdAt,
      checksum: v.checksum,
      intendedUse:
        bundle.card?.intendedUse ||
        "Not stated. Describe the decision this model supports before using it outside the lab.",
      training: {
        datasetId: v.datasetId,
        datasetFingerprint: v.datasetFingerprint,
        rows: plan.baseline.rows,
        target: plan.target,
        classes: plan.classes,
      },
      inputs: plan.columns.map((c) => ({ name: c.name, kind: c.kind })),
      features: plan.featureNames.length,
      metrics: Object.fromEntries(
        Object.entries(v.metrics || {}).map(([k, x]) => [
          k,
          typeof x === "number" ? round(x, 4) : x,
        ]),
      ),
      evaluation: bundle.evaluation || null,
      topFeatures: top,
      parameters: v.params,
      fairness: bundle.fairness || null,
      limitations: [
        "Trained on the data described above; performance on different populations or later time periods is unknown until it is monitored.",
        ...(plan.baseline.rows < 500
          ? [`The training set is small (${plan.baseline.rows} rows), so metrics are noisy.`]
          : []),
        ...(v.task === "classification" && plan.classes?.length > 2
          ? ["Multiclass probabilities are not guaranteed to be calibrated."]
          : []),
        ...(bundle.warnings || []).slice(0, 5),
      ],
      history: v.history,
    };
  }

  exportBundle(ownerId, name, version) {
    const v = this.version(ownerId, name, version);
    const bundle = this.rawBundle(ownerId, name, version);
    return {
      format: "ailab-model-1",
      name,
      meta: { ...v, stage: "none" },
      bundle,
      checksum: v.checksum,
    };
  }

  importBundle(user, limits, doc, { name = null } = {}) {
    if (doc?.format !== "ailab-model-1" || !doc.bundle)
      throw new HttpError(400, "Not an AILAB model export");
    if (hashOf(doc.bundle.estimator) !== doc.checksum)
      throw new HttpError(400, "The export is corrupted: the checksum does not match its contents");
    return this.register(user, limits, {
      name: name || doc.name,
      bundle: doc.bundle,
      metrics: doc.meta?.metrics || {},
      params: doc.meta?.params || {},
      notes: `Imported (original ${doc.name} v${doc.meta?.version})`,
      datasetFingerprint: doc.meta?.datasetFingerprint || null,
    });
  }

  staging(ownerId) {
    return this.list(ownerId).filter((m) => m.production || m.staging);
  }
}

function summarize(m) {
  const latest = m.versions.at(-1);
  const prod = m.versions.find((v) => v.stage === "production");
  const stg = m.versions.find((v) => v.stage === "staging");
  return {
    name: m.name,
    task: m.task,
    versions: m.versions.length,
    latest: latest.version,
    production: prod?.version ?? null,
    staging: stg?.version ?? null,
    algorithm: latest.algorithm,
    metrics: latest.metrics,
    updatedAt: m.updatedAt,
    createdAt: m.createdAt,
  };
}
