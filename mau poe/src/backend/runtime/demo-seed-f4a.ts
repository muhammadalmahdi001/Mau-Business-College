import type { PoeApp } from "./app";
import { C } from "./collections";
import { DAY_MS, type EvidenceDoc } from "./domain";
import { makePng } from "./demo-seed";
import { GOALS } from "../bff/f4a/goals";

/**
 * Trial data for the learner dashboards. Amina (L1) gets about ten weeks of real uploads through the evidence service,
 * collected on different days so the streak, activity grid, coverage trend and weekly goal have something true to show.
 * Trial installs only; safe to run twice.
 */
export async function seedDemoF4a(app: PoeApp): Promise<void> {
  const st = app.store;
  if (!st.get(C.person, "L1") || st.get("bff.f4a.seeded", "L1")) return;
  const now = app.rt.clock().getTime();
  const learner = { id: "L1", roles: ["student" as const] };
  const plan: Array<{ back: number; title: string; criteria: string[]; accept: boolean }> = [
    { back: 66, title: "Choosing a tape and pencil", criteria: ["C1"], accept: true },
    { back: 59, title: "Squaring a marked line", criteria: ["C2"], accept: true },
    { back: 52, title: "Marking out a shelf from the drawing", criteria: ["C2"], accept: true },
    { back: 45, title: "Setting out the cutting list", criteria: ["C1", "C2"], accept: true },
    { back: 38, title: "First saw cut along the line", criteria: ["C3"], accept: true },
    { back: 31, title: "Wearing safety boots and goggles", criteria: ["C4"], accept: true },
    { back: 24, title: "Cutting a tenon", criteria: ["C3"], accept: false },
    { back: 17, title: "Workshop floor kept clear", criteria: ["C4"], accept: false },
    { back: 10, title: "Checking the saw guard", criteria: ["C4"], accept: false },
    { back: 6, title: "Cut list with measurements", criteria: ["C1"], accept: false },
    { back: 3, title: "Joint ready for glue", criteria: ["C3"], accept: false },
    { back: 2, title: "Marking a second shelf", criteria: ["C2"], accept: false },
    { back: 1, title: "Cleaning down the bench", criteria: ["C4"], accept: false },
  ];
  for (const p of plan) {
    const when = new Date(now - p.back * DAY_MS).toISOString();
    try {
      const res: any = await app.rt.call(
        "POE-EVID-001",
        {
          portfolioId: "P1",
          title: p.title,
          filename: "work.png",
          mime: "image/png",
          bytes: makePng(640, 480, 90 + p.back),
          altText: `Photo of ${p.title.toLowerCase()}`,
          collectedAt: when,
          criterionIds: p.criteria,
        },
        learner,
      );
      if (!res.evidenceId) continue;
      const doc = st.get<EvidenceDoc>(C.evidence, res.evidenceId);
      if (doc)
        st.put(C.evidence, res.evidenceId, {
          ...doc,
          collectedAt: when,
          submittedAt: when,
          status: p.accept ? "accepted" : doc.status,
        } as EvidenceDoc);
    } catch {
      /* a refused upload just leaves the demo a little thinner */
    }
  }
  const goalAt = new Date(now - 28 * DAY_MS).toISOString();
  st.put(GOALS, "L1", { id: "L1", perWeek: 2, setAt: goalAt, history: [] });
  st.put("bff.f4a.seeded", "L1", { id: "L1", at: new Date(now).toISOString() });
}
