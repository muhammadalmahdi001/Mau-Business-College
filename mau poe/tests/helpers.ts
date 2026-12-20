import { SERVICES_BY_CODE } from "../src/backend/services";
import type { Actor, Role, Evidence, Criterion } from "../src/backend/core/types";
export const NOW = new Date("2026-10-22T09:00:00Z");
export const actor = (id: string, ...roles: Role[]): Actor => ({ id, roles });
export function call(
  code: string,
  input: unknown,
  a: Actor = actor(
    "sys",
    "system_admin",
    "institution_admin",
    "registrar",
    "qa_officer",
    "programme_coordinator",
    "internal_assessor",
    "internal_verifier",
    "trainer",
    "student",
  ),
) {
  const s = SERVICES_BY_CODE[code];
  if (!s) throw new Error("no service " + code);
  return s.execute(input as never, { actor: a, now: () => NOW }) as any;
}
export const ev = (o: Partial<Evidence> = {}): Evidence => ({
  id: "E1",
  portfolioId: "P1",
  learnerId: "L1",
  title: "Evidence",
  kind: "document",
  mime: "application/pdf",
  sizeBytes: 100,
  sha256: "a".repeat(64),
  collectedAt: "2026-09-01T00:00:00Z",
  status: "submitted",
  source: "learner",
  tags: [],
  criterionIds: ["C1"],
  version: 1,
  ...o,
});
export const cr = (id: string, unitId = "U1", required = true): Criterion => ({
  id,
  unitId,
  code: id,
  required,
});
export const throws = (fn: () => unknown, re?: RegExp) => {
  try {
    fn();
  } catch (e: any) {
    if (re && !re.test(e.message)) throw new Error(`wrong error: ${e.message}`);
    return true;
  }
  throw new Error("expected to throw");
};
