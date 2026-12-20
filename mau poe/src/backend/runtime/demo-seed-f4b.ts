import { C } from "./collections";
import { DAY_MS, type DecisionDoc, type PersonDoc, type PortfolioDoc } from "./domain";
import type { PoeApp } from "./app";
import { F4B, type LogDoc, type PlacementDoc, type WorkTaskDoc } from "../bff/f4b/store";
import { fileAppeal } from "../bff/f4b/appeals";
import { declareRpl, addExperience } from "../bff/f4b/rpl";

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Trial data for the workplace, RPL and appeals screens. Amina has a placement with six weeks of logbook entries (most signed by her
 * supervisor, the latest not yet), some confirmed tasks, and Brian has started an RPL claim. If a learner already has a "not yet competent"
 * decision, they file a real appeal through the appeals rules. Trial installs only; safe to run twice.
 */
export async function seedDemoF4b(app: PoeApp): Promise<void> {
  const st = app.store;
  if (!st.get(C.person, "L1") || st.get(F4B.placement, "L1")) return;
  const now = app.rt.clock().getTime();
  const today = day(now);
  const start = day(now - 42 * DAY_MS);
  const end = day(now + 60 * DAY_MS);
  const placement: PlacementDoc = {
    id: "L1",
    learnerId: "L1",
    employer: "Mudete Joinery Works",
    employerId: "mudete-joinery-works",
    supervisorName: "Tom Trainer",
    supervisorId: "T1",
    start,
    end,
    requiredHours: 400,
    requiredTaskTypes: ["measure_and_mark", "cut_and_join", "finish_and_inspect", "safe_working"],
    maxHoursPerDay: 10,
    maxHoursPerWeek: 48,
    visits: [{ on: day(now - 14 * DAY_MS), by: "A1" }],
    minVisits: 2,
    createdAt: new Date(now - 43 * DAY_MS).toISOString(),
  };
  st.put(F4B.placement, "L1", placement);

  const codes = placement.requiredTaskTypes;
  let seq = 0;
  for (let back = 41; back >= 1; back--) {
    const d = new Date(now - back * DAY_MS);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const id = `LG-seed-${++seq}`;
    const log: LogDoc = {
      id,
      learnerId: "L1",
      date: day(d.getTime()),
      hours: dow === 5 ? 6 : 8,
      taskCodes: [codes[seq % codes.length], codes[(seq + 1) % codes.length]],
      note:
        dow === 5
          ? "Half day: cleaned the workshop and checked tools"
          : "Worked on the shelving order",
      createdAt: new Date(d.getTime() + 18 * 3_600_000).toISOString(),
      ...(back > 8 ? { signedOn: day(d.getTime() + 2 * DAY_MS), signedBy: "T1" } : {}),
    };
    st.put(F4B.log, id, log);
  }
  const taskDays = [30, 24, 18, 12, 6];
  taskDays.forEach((back, i) => {
    const id = `WT-seed-${i + 1}`;
    const t: WorkTaskDoc = {
      id,
      learnerId: "L1",
      code: codes[i % codes.length],
      completedOn: day(now - back * DAY_MS),
      evidenceIds: ["E1"],
      ...(back > 10 ? { confirmedOn: day(now - (back - 2) * DAY_MS), confirmedBy: "T1" } : {}),
    };
    st.put(F4B.task, id, t);
  });

  // Brian starts a recognition claim.
  if (st.get(C.person, "L2")) {
    const brian = { app, actor: { id: "L2", roles: ["student" as const] } };
    try {
      await declareRpl(brian, { unitIds: ["U1"] });
      await addExperience(brian, {
        employer: "Kamau Furniture",
        role: "Carpenter’s assistant",
        from: day(now - 900 * DAY_MS),
        to: day(now - 200 * DAY_MS),
        refereeName: "Peter Kamau",
        refereeContact: "0700 000 111",
      });
    } catch {
      /* optional */
    }
  }

  // A learner with a final "not yet competent" decision files an appeal.
  const adverse = st.list<DecisionDoc>(
    C.decision,
    (d) => d.outcome === "not_yet_competent" && d.status !== "corrected",
  )[0]?.doc;
  if (adverse) {
    const p = st.get<PortfolioDoc>(C.portfolio, adverse.portfolioId);
    const person = p ? st.get<PersonDoc>(C.person, p.learnerId) : null;
    if (p && person) {
      try {
        await fileAppeal(
          { app, actor: { id: p.learnerId, roles: ["student"] } },
          {
            decisionId: adverse.id,
            informalTried: true,
            grounds: [
              {
                code: "evidence_overlooked",
                statement:
                  "I added a third photograph showing the cut line after the review, and it was not looked at.",
              },
            ],
          },
        );
      } catch {
        /* the decision may be outside the appeal window */
      }
    }
  }
  void today;
}
