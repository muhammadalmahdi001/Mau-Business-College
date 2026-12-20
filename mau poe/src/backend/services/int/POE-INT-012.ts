import { defineService, ensure } from "../../core/service";
/** Idempotency ledger decision: same key + same payload = replay stored result; same key + different payload = conflict. */
export default defineService<
  {
    key: string;
    payloadSha256: string;
    ledger: Array<{ key: string; payloadSha256: string; resultRef?: string }>;
  },
  { action: "process" | "replay" | "conflict"; resultRef?: string }
>(
  {
    code: "POE-INT-012",
    name: "Use idempotent ingestion operations",
    roles: "any",
    covers: ["POE-OPS-013", "POE-INT-013", "POE-TST-019"],
  },
  ({ key, payloadSha256, ledger }) => {
    ensure(key.length >= 8, "idempotency key too short");
    const e = ledger.find((l) => l.key === key);
    if (!e) return { action: "process" };
    return e.payloadSha256 === payloadSha256
      ? { action: "replay", resultRef: e.resultRef }
      : { action: "conflict" };
  },
);
