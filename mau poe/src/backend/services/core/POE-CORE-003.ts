import { randomBytes } from "node:crypto";
import { defineService, ensure } from "../../core/service";
const A = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const check = (s: string) => A[[...s].reduce((a, c, i) => a + A.indexOf(c) * (i + 1), 0) % 32];
type In = { op: "generate" } | { op: "verify"; id: string };
/** Globally unique portfolio identifier: POE-<year>-<10 base32 chars>-<check char>. */
export default defineService<In, { id?: string; valid?: boolean }>(
  { code: "POE-CORE-003", name: "Assign globally unique portfolio identifiers", roles: "any" },
  (i, ctx) => {
    if (i.op === "generate") {
      const raw = ctx.rand ? ctx.rand(10) : randomBytes(10);
      const body = [...raw].map((b) => A[b % 32]).join("");
      return { id: `POE-${ctx.now().getUTCFullYear()}-${body}-${check(body)}` };
    }
    const m = /^POE-(\d{4})-([0-9A-HJKMNP-TV-Z]{10})-([0-9A-HJKMNP-TV-Z])$/.exec(i.id ?? "");
    ensure(i.op === "verify", "unknown op");
    return { valid: !!m && check(m[2]) === m[3] };
  },
);
