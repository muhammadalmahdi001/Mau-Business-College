import { defineService, ensure } from "../../core/service";
export interface Session {
  uploadId: string;
  totalBytes: number;
  chunkSize: number;
  received: number[];
  chunkHashes: Record<number, string>;
}
type In =
  | { op: "start"; uploadId: string; totalBytes: number; chunkSize: number }
  | { op: "chunk"; session: Session; index: number; bytes: number; hash: string }
  | { op: "status"; session: Session };
/** Resumable chunk tracker: idempotent chunk receipt, conflict detection on re-sent chunks, and exact list of missing chunks for resume. */
export default defineService<
  In,
  {
    session: Session;
    missing: number[];
    complete: boolean;
    progressPct: number;
    duplicate?: boolean;
  }
>(
  {
    code: "POE-EVID-038",
    name: "Support resumable uploads where technically feasible",
    roles: "any",
    covers: ["POE-EVID-039", "POE-ACC-009"],
  },
  (i) => {
    let s: Session;
    if (i.op === "start") {
      ensure(i.totalBytes > 0 && i.chunkSize > 0, "invalid sizes");
      s = {
        uploadId: i.uploadId,
        totalBytes: i.totalBytes,
        chunkSize: i.chunkSize,
        received: [],
        chunkHashes: {},
      };
    } else
      s = {
        ...i.session,
        received: [...i.session.received],
        chunkHashes: { ...i.session.chunkHashes },
      };
    const n = Math.ceil(s.totalBytes / s.chunkSize);
    let duplicate = false;
    if (i.op === "chunk") {
      ensure(i.index >= 0 && i.index < n, "chunk index out of range");
      const expected = i.index === n - 1 ? s.totalBytes - s.chunkSize * (n - 1) : s.chunkSize;
      ensure(i.bytes === expected, `chunk ${i.index} should be ${expected} bytes`);
      if (s.received.includes(i.index)) {
        ensure(s.chunkHashes[i.index] === i.hash, "chunk re-sent with different content");
        duplicate = true;
      } else {
        s.received.push(i.index);
        s.chunkHashes[i.index] = i.hash;
      }
    }
    const missing = Array.from({ length: n }, (_, k) => k).filter((k) => !s.received.includes(k));
    return {
      session: s,
      missing,
      complete: missing.length === 0,
      progressPct: Math.round(((n - missing.length) / n) * 100),
      duplicate,
    };
  },
);
