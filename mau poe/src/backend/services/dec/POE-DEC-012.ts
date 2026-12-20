import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
export interface Entry {
  seq: number;
  prevHash: string;
  hash: string;
  at: string;
  by: string;
  payload: unknown;
}
type In = { op: "append"; chain: Entry[]; payload: unknown } | { op: "verify"; chain: Entry[] };
const GENESIS = "0".repeat(64);
/** Hash-chained decision history: any edit to a past entry breaks every later hash. */
export default defineService<In, { chain?: Entry[]; valid?: boolean; brokenAt?: number }>(
  {
    code: "POE-DEC-012",
    name: "Maintain a full decision history",
    roles: "any",
    covers: ["POE-AUD-018", "POE-AUD-008"],
  },
  (i, ctx) => {
    const link = (prev: string, seq: number, at: string, by: string, payload: unknown) =>
      sha256Hex(canonicalJson({ prev, seq, at, by, payload }));
    if (i.op === "append") {
      ensure(
        ctx.actor.roles.some((r) => r !== "student"),
        "students cannot append decisions",
      );
      const last = i.chain[i.chain.length - 1];
      const seq = (last?.seq ?? 0) + 1;
      const prev = last?.hash ?? GENESIS;
      const at = ctx.now().toISOString();
      return {
        chain: [
          ...i.chain,
          {
            seq,
            prevHash: prev,
            hash: link(prev, seq, at, ctx.actor.id, i.payload),
            at,
            by: ctx.actor.id,
            payload: i.payload,
          },
        ],
      };
    }
    let prev = GENESIS;
    for (let n = 0; n < i.chain.length; n++) {
      const e = i.chain[n];
      if (
        e.seq !== n + 1 ||
        e.prevHash !== prev ||
        e.hash !== link(prev, e.seq, e.at, e.by, e.payload)
      )
        return { valid: false, brokenAt: n + 1 };
      prev = e.hash;
    }
    return { valid: true };
  },
);
