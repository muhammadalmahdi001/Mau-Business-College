import type { Actor } from "../core/types";
import * as V from "../bff/verify";
import type { PoeApp } from "./app";
import { C } from "./collections";
import { DAY_MS, type EvidenceDoc, type PortfolioDoc } from "./domain";

/**
 * Trial data for the verifier and trainer screens, built on the F2 cohort: assessors record decisions through the real decision service,
 * the verifier draws a reproducible sample and raises a finding with corrective actions through the real verification rules,
 * and one learner has evidence sent back so the trainer has someone to help. Trial installs only; safe to run twice.
 */
export async function seedDemoF3(app: PoeApp): Promise<void> {
  const st = app.store;
  if (!st.get(C.staff, "V2") || st.get(V.VC.plan, "current")) return;
  const t0 = app.rt.clock().getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  const assessorOf = (pid: string): Actor => ({
    id: st.get<PortfolioDoc>(C.portfolio, pid)!.assessorId!,
    roles: ["internal_assessor"],
  });
  const decide = async (pid: string, crit: string, outcome: string, why: string) => {
    try {
      await app.rt.call(
        "POE-AUD-008",
        {
          op: "record",
          portfolioId: pid,
          criterionId: crit,
          outcome,
          rationale: why,
          evidenceIds: [],
        },
        assessorOf(pid),
      );
    } catch {
      /* skipped when the rules refuse */
    }
  };
  for (const pid of ["P6", "P8", "P9", "P13", "P14", "P15"])
    for (const e of st.list<EvidenceDoc>(C.evidence, (x) => x.portfolioId === pid))
      st.put(C.evidence, e.id, { ...e.doc, status: "accepted" } as EvidenceDoc);
  await decide("P6", "C1", "competent", "Measurements were accurate in every photo.");
  await decide("P6", "C2", "competent", "Marking out follows the drawing and is clear.");
  await decide(
    "P6",
    "C3",
    "not_yet_competent",
    "The saw cut wanders off the line in two of the pictures.",
  );
  await decide("P8", "C1", "competent", "Correct tools and a clean, accurate set-out.");
  await decide("P8", "C2", "competent", "Marking is consistent across the whole job.");
  await decide("P9", "C1", "competent", "Good, clear evidence of measuring.");
  await decide("P13", "C1", "competent", "Measuring is correct on both planks.");
  await decide("P14", "C1", "competent", "Accurate measuring shown.");
  await decide("P15", "C1", "competent", "Clear photos of correct measuring.");
  await decide("P15", "C2", "competent", "Marking out matches the plan.");
  const d9 = st.list<any>(C.decision, (d) => d.portfolioId === "P9" && d.criterionId === "C1")[0];
  if (d9) {
    try {
      await app.rt.call(
        "POE-AUD-008",
        {
          op: "correct",
          decisionId: d9.id,
          outcome: "not_yet_competent",
          rationale: "On a second look the marks are not square to the edge.",
          reason: "Second look at the photos",
        },
        assessorOf("P9"),
      );
    } catch {
      /* ignore */
    }
  }

  // The verifier draws a reproducible sample and checks the first portfolio.
  const V2: Actor = { id: "V2", roles: ["internal_verifier"] };
  const c = { app, actor: V2 };
  try {
    let plan: V.PlanDoc | null = null;
    let pid: string | undefined;
    await V.runSampling(c, {
      seed: "DEMO-2026-Q4",
      standardPct: 50,
      newAssessorPct: 100,
      minPerAssessor: 1,
      newAssessorIds: ["A3"],
    });
    plan = st.get<V.PlanDoc>(V.VC.plan, "current") ?? null;
    pid = plan?.selected.find((x) => x === "P6") ?? plan?.selected[0];
    if (pid) {
      const f = await V.recordFinding(c, pid, {
        subjectKind: "portfolio",
        subjectId: pid,
        category: "rationale_weak",
        severity: "major",
        description:
          "The decision on criterion 3 gives no reason that a second assessor could follow.",
        evidenceRefs: [pid],
      });
      const today = iso(t0).slice(0, 10);
      const due = iso(t0 + 14 * DAY_MS).slice(0, 10);
      const a = await V.createAction(c, {
        findingId: f.id,
        description:
          "Rewrite the rationale for criterion 3 so it names what was seen in the evidence.",
        assigneeId: st.get<PortfolioDoc>(C.portfolio, pid)!.assessorId!,
        dueOn: due,
      });
      void today;
      void a;
    }
    const other = plan?.selected.find((x) => x !== pid) ?? null;
    const g = !other
      ? null
      : await V.recordFinding(c, other, {
          subjectKind: "portfolio",
          subjectId: other,
          category: "evidence_insufficient",
          severity: "minor",
          description:
            "Two criteria are marked competent on one photo each; the plan asks for two.",
          evidenceRefs: ["P12"],
        }).catch(() => null);
    if (g) {
      const b = await V.createAction(c, {
        findingId: g.id,
        description: "Ask the learner for a second photo for each of the two criteria.",
        assigneeId: "T1",
        dueOn: iso(t0 + 20 * DAY_MS).slice(0, 10),
      });
      const doc = st.get<any>(C.correctiveAction, b.id);
      if (doc)
        st.put(C.correctiveAction, b.id, {
          ...doc,
          raisedAt: iso(t0 - 30 * DAY_MS),
          dueAt: iso(t0 - 3 * DAY_MS),
        });
    }
  } catch {
    /* the sample is optional for a demo */
  }

  // The trainer has a learner with a picture sent back.
  const e10 = st.list<EvidenceDoc>(C.evidence, (x) => x.portfolioId === "P10")[0];
  if (e10) st.put(C.evidence, e10.id, { ...e10.doc, status: "returned" } as EvidenceDoc);
}

/** Sign-in accounts for the verifier and the trainer, acting as the seeded staff records. */
export function seedDemoUsersF3(
  app: PoeApp,
  password: string,
  hash: (pw: string) => string,
): string[] {
  const defs: Array<[string, string[], string]> = [
    ["demo-verifier", ["internal_verifier"], "V2"],
    ["demo-trainer", ["trainer"], "T1"],
  ];
  for (const [username, roles, actorId] of defs)
    if (!app.store.get(C.users, username))
      app.store.put(C.users, username, {
        username,
        roles,
        actorId,
        passwordHash: hash(password),
        mfa: null,
        createdAt: app.rt.clock().toISOString(),
      });
  return defs.map((d) => d[0]);
}
