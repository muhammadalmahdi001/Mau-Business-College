import { createHash } from "node:crypto";
import { defineService, needRt, PoeError } from "../../core/service";
import { canonicalJson } from "../../core/hash";
/** Idempotency ledger for retried operations: the first call with a key records a fingerprint of the request and an `in_progress` marker; a replay with the same fingerprint returns the stored result; the same key with a DIFFERENT request is refused (422) so one key cannot be reused for another action. Entries expire. */
type In =
  | { op: "begin"; key: string; request: unknown; ttlHours?: number }
  | { op: "complete"; key: string; result: unknown }
  | { op: "abandon"; key: string };
interface Row {
  key: string;
  fp: string;
  status: "in_progress" | "done";
  result?: unknown;
  at: string;
  expiresAt: string;
  owner: string;
}
export default defineService<In, any>(
  { code: "POE-OPS-013", name: "Use idempotency protections for retried operations", roles: "any" },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (!/^[A-Za-z0-9:_.-]{8,128}$/.test(i.key))
      throw new PoeError("INVALID", "idempotency key must be 8-128 safe characters", 400);
    const id = `${ctx.actor.id}|${i.key}`;
    const now = ctx.now();
    const row = rt.store.get<Row>("idem.ledger", id);
    const live = row && row.expiresAt > now.toISOString() ? row : null;
    if (i.op === "begin") {
      const fp = createHash("sha256").update(canonicalJson(i.request)).digest("hex");
      if (live) {
        if (live.fp !== fp)
          throw new PoeError(
            "IDEMPOTENCY_KEY_REUSED",
            "this key was already used for a different request",
            422,
          );
        return live.status === "done"
          ? { replay: true, result: live.result }
          : { replay: false, inProgress: true };
      }
      rt.store.put("idem.ledger", id, {
        key: i.key,
        fp,
        status: "in_progress",
        at: now.toISOString(),
        expiresAt: new Date(now.getTime() + (i.ttlHours ?? 24) * 3600_000).toISOString(),
        owner: ctx.actor.id,
      } satisfies Row);
      return { replay: false, inProgress: false };
    }
    if (!live) throw new PoeError("NOT_FOUND", "no such idempotency key in progress", 404);
    if (i.op === "abandon") {
      rt.store.delete("idem.ledger", id);
      return { abandoned: true };
    }
    rt.store.put("idem.ledger", id, { ...live, status: "done", result: i.result });
    return { stored: true };
  },
);
