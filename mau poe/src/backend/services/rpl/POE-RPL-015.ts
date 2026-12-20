import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
interface T {
  seq: number;
  stage: string;
  by: string;
  at: string;
  note: string;
  prev: string;
  hash: string;
}
type In = { op: "append"; trail: T[]; stage: string; note: string } | { op: "verify"; trail: T[] };
const G = "0".repeat(64);
export default defineService<In, { trail?: T[]; valid?: boolean; brokenAt?: number }>(
  {
    code: "POE-RPL-015",
    name: "Preserve the RPL decision trail",
    roles: ["rpl_assessor", "programme_coordinator", "internal_verifier", "qa_officer"],
  },
  (i, ctx) => {
    const h = (prev: string, seq: number, stage: string, by: string, at: string, note: string) =>
      sha256Hex(canonicalJson({ prev, seq, stage, by, at, note }));
    if (i.op === "append") {
      ensure(i.note.trim().length >= 10, "note required");
      const last = i.trail[i.trail.length - 1];
      const seq = (last?.seq ?? 0) + 1;
      const prev = last?.hash ?? G;
      const at = ctx.now().toISOString();
      return {
        trail: [
          ...i.trail,
          {
            seq,
            stage: i.stage,
            by: ctx.actor.id,
            at,
            note: i.note.trim(),
            prev,
            hash: h(prev, seq, i.stage, ctx.actor.id, at, i.note.trim()),
          },
        ],
      };
    }
    let prev = G;
    for (let n = 0; n < i.trail.length; n++) {
      const e = i.trail[n];
      if (
        e.seq !== n + 1 ||
        e.prev !== prev ||
        e.hash !== h(prev, e.seq, e.stage, e.by, e.at, e.note)
      )
        return { valid: false, brokenAt: n + 1 };
      prev = e.hash;
    }
    return { valid: true };
  },
);
