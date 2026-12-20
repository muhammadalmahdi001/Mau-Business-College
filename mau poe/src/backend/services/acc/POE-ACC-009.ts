import { createHash } from "node:crypto";
import {
  conflict,
  defineService,
  ensure,
  forbidden,
  needRt,
  notFound,
  PoeError,
} from "../../core/service";
import { C } from "../../runtime/collections";

/** Largest file that can become evidence through the browser path. Video is limited to 200 MB by its own rule; the default leaves room for the container overhead. Set POE_MAX_EVIDENCE_MB to change it. */
const commitMax = () => {
  const mb = Number(process.env.POE_MAX_EVIDENCE_MB);
  return (Number.isFinite(mb) && mb >= 1 ? mb : 256) * 1024 * 1024;
};
export interface UploadSession {
  id: string;
  ownerId: string;
  portfolioId: string;
  filename: string;
  mime: string;
  totalBytes: number;
  chunkSize: number;
  received: Array<{ offset: number; length: number; sha256: string }>;
  createdAt: string;
  expiresAt: string;
  status: "open" | "complete" | "aborted";
  finalSha256?: string;
  blobKey?: string;
  committedEvidenceId?: string;
}
type In =
  | {
      op: "start";
      id: string;
      portfolioId: string;
      filename: string;
      mime: string;
      totalBytes: number;
      chunkSize?: number;
      ttlHours?: number;
    }
  | { op: "append"; sessionId: string; offset: number; bytes: Uint8Array; chunkSha256?: string }
  | { op: "status"; sessionId: string }
  | { op: "finish"; sessionId: string; expectSha256?: string }
  | { op: "abort"; sessionId: string }
  | {
      op: "commit";
      sessionId: string;
      title: string;
      criterionIds?: string[];
      altText?: string;
      transcript?: string;
      captionsVtt?: string;
      contributionStatement?: string;
      individual?: boolean;
      source?: string;
      collectedAt?: string;
      validUntil?: string;
      tags?: string[];
    };

/** Byte ranges still missing from [0,total) given the (possibly overlapping) ranges received. Pure; exported for the UI resume logic. */
export function missingRanges(
  total: number,
  got: Array<{ offset: number; length: number }>,
): Array<{ from: number; to: number }> {
  const sorted = [...got].sort((a, b) => a.offset - b.offset);
  const out: Array<{ from: number; to: number }> = [];
  let cur = 0;
  for (const g of sorted) {
    if (g.offset > cur) out.push({ from: cur, to: g.offset });
    cur = Math.max(cur, g.offset + g.length);
  }
  if (cur < total) out.push({ from: cur, to: total });
  return out;
}

/**
 * Server side of resumable uploads. Chunks may arrive in any order, be re-sent (identical bytes are accepted idempotently,
 * different bytes for the same range are refused), and the session survives a dropped connection: `status` tells the client
 * exactly which byte ranges to send next. Chunk bytes are staged encrypted in the blob store; `finish` stitches them, checks the
 * overall SHA-256 the client declared, and returns the blob key for the evidence pipeline.
 */
export default defineService<In, any>(
  {
    code: "POE-ACC-009",
    name: "Support resumable uploads",
    roles: [
      "student",
      "trainer",
      "attachment_supervisor",
      "employer_rep",
      "programme_coordinator",
      "system_admin",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const load = (id: string): UploadSession => {
      const s = rt.store.get<UploadSession>(C.upload, id);
      if (!s) throw notFound("upload session not found");
      if (s.ownerId !== ctx.actor.id && !ctx.actor.roles.includes("system_admin"))
        throw forbidden("this upload belongs to someone else");
      if (s.status === "open" && s.expiresAt < now.toISOString()) {
        s.status = "aborted";
        rt.store.put(C.upload, id, s);
      }
      return s;
    };
    if (i.op === "start") {
      ensure(/^[A-Za-z0-9_-]{6,64}$/.test(i.id), "upload id must be 6-64 URL-safe characters");
      ensure(
        i.totalBytes > 0 && i.totalBytes <= commitMax(),
        `total size must be 1 byte to ${commitMax() / 1024 / 1024} MB`,
      );
      const chunk = Math.min(Math.max(i.chunkSize ?? 1024 * 1024, 64 * 1024), 8 * 1024 * 1024);
      const existing = rt.store.get<UploadSession>(C.upload, i.id);
      if (existing) {
        if (existing.ownerId !== ctx.actor.id) throw forbidden("upload id is taken");
        return {
          sessionId: existing.id,
          resumed: true,
          missing: missingRanges(existing.totalBytes, existing.received),
          chunkSize: existing.chunkSize,
        };
      }
      const s: UploadSession = {
        id: i.id,
        ownerId: ctx.actor.id,
        portfolioId: i.portfolioId,
        filename: i.filename,
        mime: i.mime,
        totalBytes: i.totalBytes,
        chunkSize: chunk,
        received: [],
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + (i.ttlHours ?? 24) * 3600_000).toISOString(),
        status: "open",
      };
      rt.store.put(C.upload, s.id, s);
      return {
        sessionId: s.id,
        resumed: false,
        missing: [{ from: 0, to: s.totalBytes }],
        chunkSize: chunk,
      };
    }
    const s = load(i.sessionId);
    if (i.op === "status")
      return {
        status: s.status,
        receivedBytes: s.received.reduce((n, r) => n + r.length, 0),
        totalBytes: s.totalBytes,
        missing: missingRanges(s.totalBytes, s.received),
        expiresAt: s.expiresAt,
      };
    if (i.op === "abort") {
      for (const r of s.received) {
        const c = rt.store.get<{ blobKey?: string }>("upload.chunks", `${s.id}:${r.offset}`);
        if (c?.blobKey) rt.blobs.release(c.blobKey);
        rt.store.delete("upload.chunks", `${s.id}:${r.offset}`);
      }
      rt.store.put(C.upload, s.id, { ...s, status: "aborted" });
      return { aborted: true };
    }
    if (i.op === "commit") {
      if (s.status !== "complete" || !s.blobKey)
        throw conflict(`upload is ${s.status}; finish it (all bytes received) before committing`);
      if (s.committedEvidenceId)
        return {
          duplicate: true,
          evidenceId: s.committedEvidenceId,
          ok: true,
          status: "submitted",
        };
      ensure(
        s.totalBytes <= commitMax(),
        `files over ${commitMax() / 1024 / 1024} MB cannot be turned into evidence through the browser path; ask an administrator`,
      );
      const bytes = await rt.blobs.readAll(s.blobKey, commitMax());
      const res: any = await rt.call(
        "POE-EVID-001",
        {
          portfolioId: s.portfolioId,
          title: i.title,
          filename: s.filename,
          mime: s.mime,
          bytes,
          criterionIds: i.criterionIds,
          altText: i.altText,
          transcript: i.transcript,
          captionsVtt: i.captionsVtt,
          contributionStatement: i.contributionStatement,
          individual: i.individual,
          source: i.source,
          collectedAt: i.collectedAt,
          validUntil: i.validUntil,
          tags: i.tags,
          expectSha256: s.finalSha256,
        },
        ctx.actor,
      );
      if (res.evidenceId)
        rt.store.put(C.upload, s.id, { ...s, committedEvidenceId: res.evidenceId });
      // The pipeline stored its own protected copy (or refused); the staging copy is no longer needed either way.
      try {
        rt.blobs.release(s.blobKey);
      } catch {
        /* held or already released */
      }
      return res;
    }
    if (s.status !== "open") throw conflict(`upload is ${s.status}`);
    if (i.op === "append") {
      const len = i.bytes.length;
      ensure(
        len > 0 && i.offset >= 0 && i.offset + len <= s.totalBytes,
        "chunk lies outside the file",
      );
      ensure(len <= s.chunkSize, `chunk larger than the agreed ${s.chunkSize} bytes`);
      const sha = createHash("sha256").update(i.bytes).digest("hex");
      if (i.chunkSha256 && i.chunkSha256.toLowerCase() !== sha)
        throw new PoeError("CHUNK_CORRUPT", "chunk hash does not match; resend it", 422);
      const overlap = s.received.find(
        (r) => r.offset < i.offset + len && i.offset < r.offset + r.length,
      );
      if (overlap) {
        if (overlap.offset === i.offset && overlap.length === len && overlap.sha256 === sha)
          return {
            accepted: true,
            duplicate: true,
            missing: missingRanges(s.totalBytes, s.received),
          };
        throw conflict("this range was already received with different content");
      }
      const staged = await rt.blobs.put(i.bytes, { localOnly: true }); // staging pieces are temporary: they never go to remote storage
      // The session may have changed while the chunk was being stored (parallel chunks of one upload are normal), so re-read it and apply this chunk in one synchronous step: no await between read and write, hence no lost update.
      const cur = rt.store.get<UploadSession>(C.upload, s.id);
      if (!cur || cur.status !== "open") {
        try {
          rt.blobs.release(staged.key);
        } catch {
          /* already gone */
        }
        throw conflict(`upload is ${cur?.status ?? "gone"}`);
      }
      const clash = cur.received.find(
        (r) => r.offset < i.offset + len && i.offset < r.offset + r.length,
      );
      if (clash) {
        try {
          rt.blobs.release(staged.key);
        } catch {
          /* already gone */
        }
        if (clash.offset === i.offset && clash.length === len && clash.sha256 === sha)
          return {
            accepted: true,
            duplicate: true,
            missing: missingRanges(cur.totalBytes, cur.received),
          };
        throw conflict("this range was already received with different content");
      }
      rt.store.put("upload.chunks", `${s.id}:${i.offset}`, { blobKey: staged.key });
      cur.received.push({ offset: i.offset, length: len, sha256: sha });
      rt.store.put(C.upload, s.id, cur);
      s.received = cur.received;
      const missing = missingRanges(s.totalBytes, s.received);
      return {
        accepted: true,
        duplicate: false,
        missing,
        complete: missing.length === 0,
        progressPct: Math.round(
          ((s.totalBytes - missing.reduce((n, m) => n + m.to - m.from, 0)) / s.totalBytes) * 100,
        ),
      };
    }
    const missing = missingRanges(s.totalBytes, s.received);
    if (missing.length)
      throw conflict(`upload incomplete: ${missing.length} range(s) missing`) as never;
    const ordered = [...s.received].sort((a, b) => a.offset - b.offset);
    async function* parts() {
      for (const r of ordered) {
        const c = rt.store.get<{ blobKey: string }>("upload.chunks", `${s.id}:${r.offset}`);
        if (!c)
          throw new PoeError("CHUNK_LOST", "a staged chunk is missing; restart the upload", 500);
        yield* rt.blobs.read(c.blobKey);
      }
    }
    const blob = await rt.blobs.put(parts(), { expectSha256: i.expectSha256 });
    for (const r of ordered) {
      const c = rt.store.get<{ blobKey?: string }>("upload.chunks", `${s.id}:${r.offset}`);
      if (c?.blobKey) rt.blobs.release(c.blobKey);
      rt.store.delete("upload.chunks", `${s.id}:${r.offset}`);
    }
    rt.store.put(C.upload, s.id, {
      ...s,
      status: "complete",
      finalSha256: blob.sha256,
      blobKey: blob.key,
    });
    return { complete: true, sha256: blob.sha256, sizeBytes: blob.sizeBytes, blobKey: blob.key };
  },
);
