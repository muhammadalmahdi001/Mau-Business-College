// A46 TST015 — competency workflow tests: evidence is organised per element, needs enough accepted and current evidence of more than one kind, flags unreviewed or stale evidence, and only then gives a ready verdict.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { organiseEvidence } from "./a46-ai2-rules.js";
const CODE = "TST015";
export const CHECKS: Check[] = [
  {
    name: "no evidence is empty",
    run: () =>
      eq(organiseEvidence([{ id: "e1", label: "E1" }], [], new Date()).verdict, "empty", "verdict"),
  },
  {
    name: "two accepted kinds make an element sufficient",
    run: () => {
      const now = new Date("2027-01-01");
      const b = organiseEvidence(
        [{ id: "e1", label: "E1" }],
        [
          {
            id: "a",
            type: "photo",
            elementId: "e1",
            status: "accepted",
            submittedAt: now,
            description: "",
          },
          {
            id: "b",
            type: "document",
            elementId: "e1",
            status: "accepted",
            submittedAt: now,
            description: "",
          },
        ],
        now,
      );
      return all(eq(b.verdict, "ready", "ready"), eq(b.elements[0].sufficient, true, "sufficient"));
    },
  },
  {
    name: "one kind only is not enough",
    run: () => {
      const now = new Date();
      const b = organiseEvidence(
        [{ id: "e1", label: "E1" }],
        [
          {
            id: "a",
            type: "photo",
            elementId: "e1",
            status: "accepted",
            submittedAt: now,
            description: "",
          },
          {
            id: "b",
            type: "photo",
            elementId: "e1",
            status: "accepted",
            submittedAt: now,
            description: "",
          },
        ],
        now,
      );
      return eq(b.elements[0].sufficient, false, "sufficient");
    },
  },
  {
    name: "rejected evidence does not count",
    run: () => {
      const now = new Date();
      const b = organiseEvidence(
        [{ id: "e1", label: "E1" }],
        [
          {
            id: "a",
            type: "photo",
            elementId: "e1",
            status: "rejected",
            submittedAt: now,
            description: "",
          },
        ],
        now,
      );
      return eq(b.verdict, "empty", "verdict");
    },
  },
  {
    name: "old evidence is reported out of date",
    run: () => {
      const now = new Date("2027-06-01");
      const old = new Date("2024-01-01");
      const b = organiseEvidence(
        [{ id: "e1", label: "E1" }],
        [
          {
            id: "a",
            type: "photo",
            elementId: "e1",
            status: "accepted",
            submittedAt: old,
            description: "",
          },
        ],
        now,
      );
      return expect(
        b.elements[0].gaps.some((g) => /out of date/.test(g)),
        "stale not reported",
      );
    },
  },
  {
    name: "unlinked evidence is listed",
    run: () => {
      const now = new Date();
      const b = organiseEvidence(
        [{ id: "e1", label: "E1" }],
        [
          {
            id: "z",
            type: "photo",
            elementId: null,
            status: "accepted",
            submittedAt: now,
            description: "",
          },
        ],
        now,
      );
      return eq(b.unassigned, ["z"], "unassigned");
    },
  },
];
/** TST015 — competency workflow tests: evidence is organised per element, needs enough accepted and current evidence of more than one kind, flags unreviewed or stale evidence, and only then gives a ready verdict. Where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE);
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name) };
};
