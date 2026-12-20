import { defineService, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import { missingRanges } from "../acc/POE-ACC-009";
import type { UploadSession } from "../acc/POE-ACC-009";
export type FailureKind =
  | "network"
  | "timeout"
  | "chunk_corrupt"
  | "quota"
  | "too_large"
  | "type_rejected"
  | "infected"
  | "session_expired"
  | "unauthorised"
  | "server"
  | "unknown";
const GUIDE: Record<
  FailureKind,
  { recoverable: boolean; action: string; message: string; retryAfterSec?: number }
> = {
  network: {
    recoverable: true,
    action: "resume",
    message: "The connection dropped. Your upload will continue from where it stopped.",
    retryAfterSec: 3,
  },
  timeout: {
    recoverable: true,
    action: "resume",
    message: "The upload timed out. It will continue from where it stopped.",
    retryAfterSec: 5,
  },
  chunk_corrupt: {
    recoverable: true,
    action: "resend_chunk",
    message: "One part arrived damaged. Resending that part.",
  },
  quota: {
    recoverable: false,
    action: "free_space",
    message:
      "Your storage limit has been reached. Remove files you no longer need or ask your trainer.",
  },
  too_large: {
    recoverable: false,
    action: "reduce_file",
    message: "This file is larger than allowed. Compress it or split it.",
  },
  type_rejected: {
    recoverable: false,
    action: "convert_file",
    message: "This kind of file is not accepted as evidence. Convert it to an accepted format.",
  },
  infected: {
    recoverable: false,
    action: "replace_file",
    message: "This file was blocked by the safety scan. Do not retry it; use a clean copy.",
  },
  session_expired: {
    recoverable: true,
    action: "restart_session",
    message:
      "The upload session expired. Start again; parts already stored are reused where possible.",
  },
  unauthorised: {
    recoverable: false,
    action: "sign_in",
    message: "You were signed out. Sign in and resume.",
  },
  server: {
    recoverable: true,
    action: "resume",
    message: "The server had a problem. Your upload will retry automatically.",
    retryAfterSec: 10,
  },
  unknown: {
    recoverable: true,
    action: "retry",
    message: "Something went wrong. You can try again; nothing was lost.",
    retryAfterSec: 10,
  },
};
/** Upload progress and recoverable failures. `progress` reads the real resumable session: percent, bytes left, ranges still needed, throughput and ETA from the recent chunk timings you pass (client-side clock), and the next chunk to send. `classify` turns an error into a recoverable/not-recoverable plain-language instruction and an exponential back-off schedule. */
type In =
  | { op: "progress"; sessionId: string; samples?: Array<{ at: number; bytes: number }> }
  | { op: "classify"; status?: number; code?: string; message?: string; attempt?: number };
export default defineService<In, any>(
  { code: "POE-EVID-039", name: "Support upload progress and recoverable failures", roles: "any" },
  (i, ctx) => {
    if (i.op === "classify") {
      const c = (i.code ?? "").toUpperCase();
      const s = i.status ?? 0;
      const m = (i.message ?? "").toLowerCase();
      const kind: FailureKind =
        c === "CHUNK_CORRUPT"
          ? "chunk_corrupt"
          : c === "QUOTA_EXCEEDED" || /quota|storage limit/.test(m)
            ? "quota"
            : s === 413 || /too large/.test(m)
              ? "too_large"
              : /not accepted|unsupported|type/.test(m) && s === 422
                ? "type_rejected"
                : /infected|malware|virus/.test(m)
                  ? "infected"
                  : s === 401
                    ? "unauthorised"
                    : s === 404 || c === "NOT_FOUND" || /expired/.test(m)
                      ? "session_expired"
                      : s === 408 || /timeout|timed out/.test(m)
                        ? "timeout"
                        : s === 0 || /network|failed to fetch|econn|offline/.test(m)
                          ? "network"
                          : s >= 500
                            ? "server"
                            : "unknown";
      const g = GUIDE[kind];
      const att = Math.max(0, i.attempt ?? 0);
      const base = g.retryAfterSec ?? 0;
      const backoff = g.recoverable
        ? Math.min(300, Math.round(base * 2 ** Math.min(att, 6) * (0.75 + ((att * 37) % 50) / 100)))
        : null;
      return { kind, ...g, nextRetryInSec: backoff, giveUp: g.recoverable && att >= 8 };
    }
    const rt = needRt(ctx);
    const s = rt.store.get<UploadSession>(C.upload, i.sessionId);
    if (!s) throw notFound("upload session not found");
    if (s.ownerId !== ctx.actor.id && !ctx.actor.roles.includes("system_admin"))
      throw notFound("upload session not found");
    const miss = missingRanges(s.totalBytes, s.received);
    const left = miss.reduce((n, m) => n + m.to - m.from, 0);
    const done = s.totalBytes - left;
    let bps: number | null = null;
    const sm = [...(i.samples ?? [])].sort((a, b) => a.at - b.at).slice(-10);
    if (sm.length >= 2) {
      const dt = (sm[sm.length - 1].at - sm[0].at) / 1000;
      const db = sm.slice(1).reduce((n, x) => n + x.bytes, 0);
      if (dt > 0 && db > 0) bps = Math.round(db / dt);
    }
    const nextFrom = miss[0]?.from ?? null;
    return {
      status: s.status,
      percent: Math.floor((done / s.totalBytes) * 100),
      bytesDone: done,
      bytesLeft: left,
      missing: miss,
      next:
        nextFrom === null
          ? null
          : { offset: nextFrom, length: Math.min(s.chunkSize, miss[0].to - nextFrom) },
      throughputBps: bps,
      etaSec: bps ? Math.ceil(left / bps) : null,
      expiresAt: s.expiresAt,
      canResume: s.status === "open",
    };
  },
);
