import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
/** Storage architecture inventory: reconciles three views of storage — blob store, file metadata and evidence records — and reports orphans (blobs nothing refers to), dangling references (metadata/evidence pointing at missing blobs), reference-count mismatches and the deduplication saving. Read-only. */
export default defineService<
  { includeKeys?: boolean },
  {
    blobs: { count: number; bytes: number; byKeyId: Record<string, number> };
    files: number;
    evidence: number;
    orphanBlobs: string[];
    danglingFiles: string[];
    danglingEvidence: string[];
    refMismatches: Array<{ key: string; recorded: number; actual: number }>;
    dedupSavingBytes: number;
    healthy: boolean;
  }
>(
  {
    code: "POE-STO-001",
    name: "Use the existing approved storage architecture",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const blobs = rt.blobs.list();
    const bm = new Map(blobs.map((b) => [b.key, b]));
    const files = rt.store.list<{ id: string; blobKey: string }>(C.fileMeta).map((x) => x.doc);
    const evs = rt.store.list<EvidenceDoc>(C.evidence).map((x) => x.doc);
    const refs = new Map<string, number>();
    for (const f of files) refs.set(f.blobKey, (refs.get(f.blobKey) ?? 0) + 1);
    for (const u of rt.store.list<{
      blobKey?: string;
      committedEvidenceId?: string;
      status?: string;
    }>(C.upload))
      if (u.doc.blobKey && !u.doc.committedEvidenceId && u.doc.status !== "aborted")
        /* a committed session's staging copy has been released */ refs.set(
          u.doc.blobKey,
          (refs.get(u.doc.blobKey) ?? 0) + 1,
        );
    const orphan = blobs.filter((b) => !refs.has(b.key)).map((b) => b.key);
    const dangF = files.filter((f) => !bm.has(f.blobKey)).map((f) => f.id);
    const dangE = evs
      .filter((e) => e.fileKey && !bm.has(e.fileKey) && !(e as any).disposedAt)
      .map((e) => e.id);
    const mism = blobs
      .filter((b) => refs.has(b.key) && refs.get(b.key) !== b.refs)
      .map((b) => ({ key: b.key, recorded: b.refs, actual: refs.get(b.key)! }));
    const byKey: Record<string, number> = {};
    for (const b of blobs) byKey[b.keyId] = (byKey[b.keyId] ?? 0) + 1;
    const saving = blobs.reduce((n, b) => n + b.sizeBytes * Math.max(0, b.refs - 1), 0);
    return {
      blobs: {
        count: blobs.length,
        bytes: blobs.reduce((n, b) => n + b.sizeBytes, 0),
        byKeyId: byKey,
      },
      files: files.length,
      evidence: evs.length,
      orphanBlobs: i.includeKeys ? orphan : orphan.slice(0, 20),
      danglingFiles: dangF,
      danglingEvidence: dangE,
      refMismatches: mism,
      dedupSavingBytes: saving,
      healthy: !dangF.length && !dangE.length,
    };
  },
);
