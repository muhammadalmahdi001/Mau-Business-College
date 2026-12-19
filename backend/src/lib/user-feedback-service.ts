// A40 UX020 — user feedback collection. Anyone signed in can tell the college what is confusing, broken or good about the page they are on; staff triage it (new → triaged → planned → done, or declined with a reason) and see which pages attract the most feedback.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { feedbackProblem, feedbackSummary, triageProblem } from "./a40-ux-rules.js";
const STAFF = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
];
type Actor = { id: string; role: string };
export async function submit(
  user: Actor,
  o: { route: string; category: string; message: string; rating?: number },
  now = new Date(),
) {
  const bad = feedbackProblem(o);
  if (bad) return fail(400, bad);
  const recent = await prisma.userFeedback.count({
    where: { userId: user.id, createdAt: { gt: new Date(now.getTime() - 3_600_000) } },
  });
  if (recent >= 5)
    return fail(429, "You have sent several messages in the last hour. Please wait a little.");
  const row = await prisma.userFeedback.create({
    data: {
      userId: user.id,
      route: o.route,
      category: o.category,
      message: o.message.trim(),
      rating: o.rating ?? null,
      createdAt: now,
    },
  });
  return { id: row.id, thanks: true };
}
export const mine = (user: Actor) =>
  prisma.userFeedback.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      route: true,
      category: true,
      message: true,
      status: true,
      triageNote: true,
      createdAt: true,
    },
  });
export async function queue(actor: Actor, status = "new") {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const [rows, all] = await Promise.all([
    prisma.userFeedback.findMany({ where: { status }, orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.userFeedback.findMany({
      orderBy: { createdAt: "desc" },
      take: 1000,
      select: { route: true, category: true, rating: true, status: true },
    }),
  ]);
  return { rows, summary: feedbackSummary(all) };
}
export async function triage(
  actor: Actor,
  id: string,
  status: string,
  note?: string,
  now = new Date(),
) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const f = await prisma.userFeedback.findUnique({ where: { id } });
  if (!f) return fail(404, "Feedback not found.");
  const bad = triageProblem(f.status, status, note);
  if (bad) return fail(409, bad);
  const row = await prisma.userFeedback.update({
    where: { id },
    data: {
      status,
      triagedById: actor.id,
      triagedAt: now,
      triageNote: note?.slice(0, 500) ?? null,
    },
  });
  if (["done", "declined"].includes(status))
    await notify(
      f.userId,
      "About your feedback",
      status === "done"
        ? "Thank you — what you reported has been dealt with."
        : `We have looked at your feedback and will not act on it now: ${note}`,
    );
  await audit(actor.id, "FEEDBACK_TRIAGED", "UserFeedback", id, { status });
  return row;
}
