import { defineService, ensure, needRt } from "../../core/service";
import { statSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const dirSize = (d: string): { files: number; bytes: number } => {
  let files = 0,
    bytes = 0;
  if (!existsSync(d)) return { files, bytes };
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) {
      const s = dirSize(p);
      files += s.files;
      bytes += s.bytes;
    } else {
      files++;
      bytes += statSync(p).size;
    }
  }
  return { files, bytes };
};
type In =
  | { op: "measure" }
  | {
      op: "plan";
      learners: number;
      portfoliosPerLearner?: number;
      evidenceFilesPerPortfolio?: number;
      averageFileMB?: number;
      retentionYears: number;
      backupsKept?: number;
      growthPerYear?: number;
    }
  | { op: "document"; learners?: number; retentionYears?: number };
const GB = 1024 ** 3,
  MB = 1024 ** 2;
const r2 = (n: number) => Math.round(n * 100) / 100;
/**
 * Storage and backup requirements worked out from this instance, not from a template. `measure` reports what is stored now (documents per
 * collection, blobs and their bytes, the journal and the backups on disk). `plan` projects capacity for a stated number of learners, evidence
 * size and retention period, with the backup multiple. `document` returns both as Markdown.
 */
export default defineService<In, Record<string, unknown>>(
  {
    code: "POE-DOC-015",
    name: "Document storage and backup requirements",
    roles: ["system_admin", "institution_admin", "qa_officer", "auditor"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const measure = () => {
      const cols = rt.store
        .collections()
        .map((c) => ({ collection: c, documents: rt.store.list(c).length }));
      const blobs = rt.blobs.list();
      const blobBytes = blobs.reduce((n, b) => n + b.sizeBytes, 0);
      const dataDir = (rt.config as { dataDir?: string }).dataDir;
      const disk = dataDir ? dirSize(dataDir) : { files: 0, bytes: 0 };
      const bk = dataDir ? dirSize(join(dataDir, "backups")) : { files: 0, bytes: 0 };
      return {
        collections: cols.length,
        documents: cols.reduce((n, c) => n + c.documents, 0),
        largest: cols.sort((a, b) => b.documents - a.documents).slice(0, 5),
        blobs: blobs.length,
        blobBytes,
        averageBlobBytes: blobs.length ? Math.round(blobBytes / blobs.length) : 0,
        onDiskBytes: disk.bytes,
        onDiskFiles: disk.files,
        backupBytes: bk.bytes,
        backupFiles: bk.files,
        dataDir: dataDir ?? null,
      };
    };
    const plan = (p: Extract<In, { op: "plan" }>) => {
      for (const f of ["learners", "retentionYears"] as const)
        ensure(Number.isFinite(p[f]) && p[f] > 0, `${f} must be a positive number`);
      const ppl = p.portfoliosPerLearner ?? 1,
        fpp = p.evidenceFilesPerPortfolio ?? 30,
        mb = p.averageFileMB ?? 4,
        keep = p.backupsKept ?? 14,
        growth = p.growthPerYear ?? 0;
      for (const [n, v] of Object.entries({ ppl, fpp, mb, keep, growth }))
        ensure(Number.isFinite(v) && v >= 0, `${n} must be zero or more`);
      const m = measure();
      const avgDocs = m.documents;
      const evidenceBytes = p.learners * ppl * fpp * mb * MB;
      let total = 0;
      let cohort = p.learners;
      const perYear: number[] = [];
      for (let y = 0; y < p.retentionYears; y++) {
        total += cohort * ppl * fpp * mb * MB;
        perYear.push(r2(total / GB));
        cohort = cohort * (1 + growth);
      }
      const recordBytes =
        Math.max(avgDocs ? (m.onDiskBytes - m.blobBytes) / Math.max(avgDocs, 1) : 2048, 512) *
        p.learners *
        ppl *
        40 *
        p.retentionYears; /* ~40 records per portfolio, sized from this instance */
      const live = total + recordBytes;
      const backups = (recordBytes + total / p.retentionYears) * keep + live * 0.1;
      return {
        assumptions: {
          learners: p.learners,
          portfoliosPerLearner: ppl,
          evidenceFilesPerPortfolio: fpp,
          averageFileMB: mb,
          retentionYears: p.retentionYears,
          backupsKept: keep,
          growthPerYear: growth,
        },
        evidenceGB: r2(evidenceBytes / GB),
        liveGBAtEndOfRetention: r2(live / GB),
        recordsGB: r2(recordBytes / GB),
        backupGB: r2(backups / GB),
        totalGB: r2((live + backups) / GB),
        recommendedDiskGB: Math.ceil(((live + backups) * 1.3) / GB),
        cumulativeEvidenceGBByYear: perYear,
        note: "Backups hold the record store and the evidence changes since the last full copy; evidence blobs are content-addressed so identical files are stored once. 30% headroom is added.",
      };
    };
    if (i.op === "measure") return measure();
    if (i.op === "plan") return plan(i);
    const m = measure();
    const p = plan({
      op: "plan",
      learners: i.learners ?? 500,
      retentionYears: i.retentionYears ?? 7,
    });
    return {
      markdown: [
        "# Storage and backup requirements (POE-DOC-015)",
        "",
        `Measured on this instance: ${m.documents} records in ${m.collections} collections, ${m.blobs} evidence files (${r2(m.blobBytes / MB)} MB), ${r2(m.onDiskBytes / MB)} MB on disk, ${r2(m.backupBytes / MB)} MB of backups.`,
        "",
        `## Projection for ${p.assumptions.learners} learners over ${p.assumptions.retentionYears} years`,
        "",
        `- Evidence per cohort year: ${p.evidenceGB} GB`,
        `- Live data at the end of retention: ${p.liveGBAtEndOfRetention} GB`,
        `- Backups (${p.assumptions.backupsKept} kept): ${p.backupGB} GB`,
        `- Recommended disk: ${p.recommendedDiskGB} GB`,
        "",
        "Evidence is encrypted at rest (AES-GCM) and stored by content hash. Back up the data directory and keep the signing secret (`POE_SECRET`) separately; without it encrypted evidence cannot be read.",
      ].join("\n"),
      measured: m,
      plan: p,
    };
  },
);
