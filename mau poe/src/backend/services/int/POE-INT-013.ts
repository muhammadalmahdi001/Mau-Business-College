import { createHash } from "node:crypto";
import { defineService, needRt } from "../../core/service";
export type Outcome =
  | { ok: true }
  | {
      ok: false;
      status: number;
      message?: string;
      retryAfterSec?: number;
      timeout?: boolean;
      network?: boolean;
    };
/** Pure retry decision for an external call result. Exported for the sync services and tests. */
export function decideRetry(
  o: Outcome,
  attempt: number,
  opts: { maxAttempts?: number; baseSec?: number; capSec?: number; jitterKey?: string } = {},
): {
  action: "done" | "retry" | "give_up" | "reconcile_first";
  delaySec: number | null;
  reason: string;
} {
  if (o.ok) return { action: "done", delaySec: null, reason: "succeeded" };
  const max = opts.maxAttempts ?? 6;
  const base = opts.baseSec ?? 5;
  const cap = opts.capSec ?? 3600;
  const permanent =
    !o.timeout &&
    !o.network &&
    o.status >= 400 &&
    o.status < 500 &&
    ![408, 409, 425, 429].includes(o.status);
  if (permanent)
    return { action: "give_up", delaySec: null, reason: `permanent client error ${o.status}` };
  if (attempt >= max)
    return { action: "give_up", delaySec: null, reason: `gave up after ${attempt} attempts` };
  const jitter = opts.jitterKey
    ? (parseInt(
        createHash("sha256").update(`${opts.jitterKey}:${attempt}`).digest("hex").slice(0, 4),
        16,
      ) %
        1000) /
      1000
    : 0.5;
  const expo = Math.min(cap, base * 2 ** attempt);
  const delay = Math.max(o.retryAfterSec ?? 0, Math.round(expo * (0.5 + jitter / 2)));
  if (o.timeout || (o.status === 0 && !o.network))
    return {
      action: "reconcile_first",
      delaySec: delay,
      reason:
        "the request may have succeeded before the timeout; check the remote state before sending again",
    };
  return {
    action: "retry",
    delaySec: delay,
    reason:
      o.status === 429
        ? "rate limited"
        : o.status === 409
          ? "conflict; re-read before retrying"
          : o.network
            ? "network error"
            : `server error ${o.status}`,
  };
}
type In =
  | { op: "decide"; outcome: Outcome; attempt: number; jitterKey?: string }
  | {
      op: "reconcile";
      local: Array<{ key: string; sha256: string }>;
      remote: Array<{ key: string; sha256: string }>;
    };
/** Safe retry and reconciliation. `decide` returns what to do after a failed call (including "check the remote side first" after a timeout, because the request may have been applied). `reconcile` compares keyed hashes from both sides and lists what to send, what to re-send because it differs, and what exists only remotely (never auto-deleted). */
export default defineService<In, any>(
  {
    code: "POE-INT-013",
    name: "Support safe retry and reconciliation",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  (i, ctx) => {
    if (i.op === "decide") return decideRetry(i.outcome, i.attempt, { jitterKey: i.jitterKey });
    needRt(ctx);
    const remote = new Map(i.remote.map((r) => [r.key, r.sha256]));
    const local = new Map(i.local.map((r) => [r.key, r.sha256]));
    const missingRemote = [...local.keys()].filter((k) => !remote.has(k));
    const differing = [...local]
      .filter(([k, h]) => remote.has(k) && remote.get(k) !== h)
      .map(([k]) => k);
    const onlyRemote = [...remote.keys()].filter((k) => !local.has(k));
    return {
      toSend: missingRemote.sort(),
      toResend: differing.sort(),
      onlyRemote: onlyRemote.sort(),
      inSync: !missingRemote.length && !differing.length && !onlyRemote.length,
      localCount: local.size,
      remoteCount: remote.size,
    };
  },
);
