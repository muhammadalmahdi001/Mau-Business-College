import { C, C2 } from "./collections";
import { DAY_MS, type PortfolioDoc, type ReviewDoc } from "./domain";
import type { FeedbackDoc } from "../services/cont/POE-CONT-004";
import type { PoeApp } from "./app";

/**
 * Trial data for the assessor, verifier and trainer dashboards. Review history and feedback are the kind of records a working
 * assessor leaves behind, spread over eight weeks so turnaround, weekly counts and feedback read rates have something to show.
 * Decisions are not touched: they are hash-chained and keep the time they were really recorded. Trial installs only; safe to run twice.
 */
export async function seedDemoF4c(app: PoeApp): Promise<void> {
  const st = app.store;
  const assessorId = "A1";
  if (!st.get(C.staff, assessorId) || st.get("bff.f4c.seeded", "v1")) return;
  const now = app.rt.clock().getTime();
  const portfolios = st
    .list<PortfolioDoc>(C.portfolio, (p) => p.assessorId === assessorId)
    .map((x) => x.doc);
  if (!portfolios.length) return;

  // Finished reviews: different turnaround each, a couple late.
  const turnarounds = [1, 2, 2, 3, 3, 4, 5, 9];
  turnarounds.forEach((days, i) => {
    const p = portfolios[i % portfolios.length];
    const assigned = now - (56 - i * 6) * DAY_MS;
    const review: ReviewDoc = {
      id: `RV-seed-${i + 1}`,
      portfolioId: p.id,
      assessorId,
      assignedAt: new Date(assigned).toISOString(),
      dueAt: new Date(assigned + 5 * DAY_MS).toISOString(),
      status: "complete",
      escalationLevel: days > 5 ? 1 : 0,
      completedAt: new Date(assigned + days * DAY_MS).toISOString(),
    };
    st.put(C.review, review.id, review);
  });

  // Feedback given across the weeks; older items have been read.
  const notes = [
    "Good clear photograph of the cut line.",
    "Show the measuring step as well as the result.",
    "Please label each photo with the task it shows.",
    "Safe working is well shown. Add the guard check.",
    "Your marking out is accurate. Add a second joint.",
  ];
  notes.forEach((text, i) => {
    const p = portfolios[i % portfolios.length];
    const at = new Date(now - (49 - i * 9) * DAY_MS).toISOString();
    const fb: FeedbackDoc = {
      id: `FB-seed-${i + 1}`,
      portfolioId: p.id,
      from: assessorId,
      text,
      nextStep: "Add one more piece of evidence for this criterion.",
      givenAt: at,
      provisional: true,
      ...(i < 3 ? { acknowledgedAt: new Date(Date.parse(at) + 2 * DAY_MS).toISOString() } : {}),
    };
    st.put(C2.feedback, fb.id, fb);
  });
  st.put("bff.f4c.seeded", "v1", { id: "v1", at: new Date(now).toISOString() });
}
