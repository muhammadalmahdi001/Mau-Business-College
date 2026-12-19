// A45 TST032 — audit-log integrity: the sealed hash chain, re-verified against the database on request.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { GENESIS, sealHash, verifyChain, type AuditRow } from "./a35-sec-rules.js";
import { verifyAuditChain } from "./audit-log-seal-service.js";
const row = (n: number): AuditRow => ({
  id: `r${n}`,
  userId: "u1",
  action: "LOGIN",
  entityType: "User",
  entityId: "u1",
  metadata: { n },
  createdAt: new Date(`2027-01-01T10:0${n}:00Z`),
});
const CODE = "TST032";
export const CHECKS: Check[] = [
  {
    name: "untouched chain verifies",
    run: () => {
      const r = [row(1)];
      const h = sealHash(GENESIS, r);
      return eq(
        verifyChain([{ seq: 1, count: 1, prevHash: GENESIS, hash: h }], new Map([[1, r]])).ok,
        true,
        "chain",
      );
    },
  },
  {
    name: "edited entry is detected",
    run: () => {
      const r = [row(1)];
      const h = sealHash(GENESIS, r);
      return eq(
        verifyChain(
          [{ seq: 1, count: 1, prevHash: GENESIS, hash: h }],
          new Map([[1, [{ ...r[0], action: "X" }]]]),
        ).ok,
        false,
        "edit",
      );
    },
  },
  {
    name: "deleted entry is detected",
    run: () => {
      const r = [row(1), row(2)];
      const h = sealHash(GENESIS, r);
      return eq(
        verifyChain([{ seq: 1, count: 2, prevHash: GENESIS, hash: h }], new Map([[1, [r[0]]]])).ok,
        false,
        "delete",
      );
    },
  },
  {
    name: "removed seal is detected",
    run: () =>
      eq(
        verifyChain([{ seq: 2, count: 0, prevHash: "f".repeat(64), hash: "a" }], new Map([[2, []]]))
          .ok,
        false,
        "seal removed",
      ),
  },
];
/** TST032 — audit-log integrity: the sealed hash chain, re-verified against the database on request. — where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE, { black: true });
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name) };
};
/** Re-reads the stored audit log and verifies the sealed chain against it (needs the database). */
export const verifyStored = (actor: K.Actor, last?: number) => {
  K.mustSeeTests(actor);
  return verifyAuditChain(actor, { last });
};
