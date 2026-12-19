import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { sha } from "../../core/util.mjs";
export default svc({
  id: "PTL-205",
  lab: "PTLLAB",
  title:
    "Data-subject access export: collect a learner's stored data, redact internal fields & sign a manifest",
  summary:
    "Builds a subject-access export for one learner: gathers everything stored in that learner's workspace, applies redaction rules for fields that expose other people or security internals, counts records per category, computes a SHA-256 for each part and for the whole bundle so the recipient can verify it was not altered, and writes the request into the audit log.",
  actor: "admin",
  stateful: true,
  fields: [
    f("userId", "text", "student1"),
    f(
      "redactKeys",
      "json",
      ["password", "passwordHash", "secret", "token", "internalNote", "graderComment"],
      "field names removed wherever they appear",
    ),
    f("includeAttempts", "text", "yes", "include attempt history", ["yes", "no"]),
    f("requestRef", "text", "DSAR-2026-014"),
  ],
  run(i, ctx) {
    need(
      /^[\w.@-]{1,64}$/.test(i.userId) && /^[\w-]{1,40}$/.test(i.requestRef),
      "valid userId and requestRef",
    );
    const S = ctx.wsOf(i.userId),
      keys = S.keys("");
    if (!keys.length)
      return {
        found: false,
        subject: i.userId,
        request: i.requestRef,
        message: `no stored data for "${i.userId}": nothing to export. Confirm the identifier with the requester and check the roster before replying that no data is held.`,
        totalRecords: 0,
      };
    const red = new Set(i.redactKeys.map((k) => k.toLowerCase()));
    let removed = 0;
    const clean = (v) => {
      if (Array.isArray(v)) return v.map(clean);
      if (v && typeof v === "object") {
        const o = {};
        for (const [k, x] of Object.entries(v)) {
          if (red.has(k.toLowerCase())) {
            removed++;
            continue;
          }
          o[k] = clean(x);
        }
        return o;
      }
      return v;
    };
    const parts = {};
    for (const k of keys) {
      if (k.startsWith("attempt:") && i.includeAttempts !== "yes") continue;
      const cat = k.split(":")[0];
      const data = clean(S.get(k));
      (parts[cat] ||= {})[k] = data;
    }
    const cats = Object.entries(parts).map(([c, d]) => {
        const json = JSON.stringify(d);
        return {
          category: c,
          records: Object.keys(d).length,
          bytes: Buffer.byteLength(json),
          sha256: sha(json),
        };
      }),
      bundle = sha(cats.map((c) => c.sha256).join("")),
      manifest = {
        subject: i.userId,
        request: i.requestRef,
        generatedAt: ctx.now().toISOString(),
        categories: cats,
        redactedFieldOccurrences: removed,
        bundleSha256: bundle,
      };
    const log = ctx.sys.get("dsar-log") || [];
    ctx.sys.put(
      "dsar-log",
      [...log, { ref: i.requestRef, subject: i.userId, at: manifest.generatedAt, bundle }].slice(
        -500,
      ),
    );
    ctx.audit("dsar.export", i.userId, { ref: i.requestRef, categories: cats.length });
    return {
      manifest,
      totalRecords: cats.reduce((a, c) => a + c.records, 0),
      totalBytes: cats.reduce((a, c) => a + c.bytes, 0),
      data: parts,
      verification:
        "recompute SHA-256 over each category JSON and over the concatenated hashes: it must equal bundleSha256",
      obligations:
        "Verify the requester's identity first; deliver through a secure channel; respond within the statutory deadline; remove other people's personal data from shared records before release.",
      note: "The export log records that an export happened and its hash, never the data itself.",
    };
  },
});
