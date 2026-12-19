// B6 DPIA service: DPR-035 flag high-risk processing, DPR-036 score and residual risk, DPR-037 approval and review triggers.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { DPR_DECIDE, DPR_READ, DPR_WORK } from "./b4-dpr-service.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b6-dpa-rules.js";

const read = (a: Actor) =>
  may(DPR_READ, a, "DPIAs are for the data protection team, the Principal and auditors.");
const work = (a: Actor) => may(DPR_WORK, a, "Auditors can read DPIAs but not change them.");
const mits = (v: unknown): R.Mitigation[] => (Array.isArray(v) ? (v as R.Mitigation[]) : []);

export async function options(actor: Actor) {
  read(actor);
  const acts = await prisma.b6LawfulBasis.findMany({
    where: { status: "approved" },
    select: { id: true, code: true, activity: true, special: true, childrenData: true },
    orderBy: { activity: "asc" },
  });
  return {
    factors: R.FACTORS,
    levels: R.LEVELS,
    changes: R.CHANGES,
    activities: acts,
    maxReduction: R.MAX_REDUCTION,
    canWork: DPR_WORK.includes(actor.role as never),
    canApprove: DPR_DECIDE.includes(actor.role as never),
  };
}
/** Screening (DPR-035): the same rule the DPIA uses, usable before a DPIA exists. */
export async function screen(actor: Actor, i: { factors: R.Factors; activityId?: string | null }) {
  read(actor);
  const bad = R.factorProblem(i.factors);
  if (bad) fail(400, bad);
  const a = i.activityId
    ? await prisma.b6LawfulBasis.findUnique({ where: { id: i.activityId } })
    : null;
  const ctx = { special: a?.special, children: a?.childrenData };
  const score = R.scoreOf(i.factors);
  const existing = a
    ? await prisma.b6Dpia.findFirst({
        where: {
          activityId: a.id,
          status: { in: ["approved", "assessed", "draft", "review_due"] },
        },
        select: { code: true, status: true },
      })
    : null;
  return {
    score,
    level: R.levelOf(score),
    triggers: R.triggers(i.factors, ctx),
    dpiaRequired: R.requiresDpia(i.factors, ctx),
    existing,
  };
}
const shape = (d: any, who: Map<string, any>, now: Date) => ({
  id: d.id,
  code: d.code,
  title: d.title,
  activityId: d.activityId,
  description: d.description,
  triggers: d.triggers as string[],
  factors: d.factors as R.Factors,
  score: d.score,
  level: d.inherentLevel,
  mitigations: mits(d.mitigations),
  residualScore: d.residualScore,
  residualLevel: d.residualLevel,
  status: d.status,
  owner: nameOf(who, d.ownerId),
  ownerId: d.ownerId,
  approvedBy: d.approvedById ? nameOf(who, d.approvedById) : null,
  approvedAt: d.approvedAt,
  decisionNote: d.decisionNote,
  nextReviewAt: d.nextReviewAt,
  review: R.dueState(d.nextReviewAt, now),
  createdAt: d.createdAt,
});
export async function list(actor: Actor) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6Dpia.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.ownerId, r.approvedById ?? ""]).filter(Boolean));
  const items = rows.map((r) => shape(r, who, now));
  return {
    items,
    tally: {
      draft: items.filter((i) => i.status === "assessed" || i.status === "draft").length,
      approved: items.filter((i) => i.status === "approved").length,
      reviewDue: items.filter(
        (i) => i.status === "review_due" || (i.status === "approved" && i.review !== "ok"),
      ).length,
      highResidual: items.filter(
        (i) =>
          i.status !== "rejected" &&
          (i.residualLevel === "high" || i.residualLevel === "very_high"),
      ).length,
    },
  };
}
export async function create(
  actor: Actor,
  i: {
    title: string;
    description: string;
    activityId?: string | null;
    factors: R.Factors;
    mitigations: R.Mitigation[];
  },
) {
  work(actor);
  if (clean(i.title).length < 5) fail(400, "Give the DPIA a title.");
  if (clean(i.description).length < 40)
    fail(400, "Describe the processing in at least 40 characters.");
  const bad = R.factorProblem(i.factors) ?? R.mitigationProblem(i.mitigations);
  if (bad) fail(400, bad);
  const a = i.activityId
    ? await prisma.b6LawfulBasis.findUnique({ where: { id: i.activityId } })
    : null;
  if (i.activityId && !a) fail(404, "That register entry does not exist.");
  const score = R.scoreOf(i.factors);
  const res = R.residual(score, i.mitigations);
  const now = new Date();
  const row = await prisma.b6Dpia.create({
    data: {
      code: await nextCode("b6Dpia", "DPIA", now),
      title: clean(i.title),
      activityId: a?.id ?? null,
      description: clean(i.description),
      triggers: R.triggers(i.factors, { special: a?.special, children: a?.childrenData }) as never,
      factors: i.factors as never,
      score,
      inherentLevel: R.levelOf(score),
      mitigations: i.mitigations as never,
      residualScore: res.score,
      residualLevel: res.level,
      status: "assessed",
      ownerId: actor.id,
    },
  });
  await audit(actor, "DPIA_ASSESSED", "B6Dpia", row.id, {
    code: row.code,
    score,
    residual: res.score,
  });
  const deciders = await prisma.user.findMany({
    where: { role: { in: [...DPR_DECIDE] as never[] }, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    deciders.map((u) => u.id),
    `DPIA to approve: ${row.title}`,
    `${row.code} has a ${res.level.replace("_", " ")} residual risk and is waiting for a decision.`,
  );
  return {
    id: row.id,
    code: row.code,
    score,
    level: row.inherentLevel,
    residualScore: res.score,
    residualLevel: res.level,
  };
}
/** Tick off a safeguard once it is in place. The residual risk is recalculated. */
export async function completeMitigation(actor: Actor, id: string, index: number) {
  work(actor);
  const d = await prisma.b6Dpia.findUnique({ where: { id } });
  if (!d) fail(404, "That DPIA does not exist.");
  if (d.status === "rejected") fail(409, "A rejected DPIA cannot be changed.");
  const m = mits(d.mitigations);
  if (!m[index]) fail(404, "That safeguard does not exist.");
  if (m[index].done) fail(409, "That safeguard is already marked as in place.");
  m[index] = { ...m[index], done: true };
  const res = R.residual(d.score, m);
  await prisma.b6Dpia.update({
    where: { id },
    data: { mitigations: m as never, residualScore: res.score, residualLevel: res.level },
  });
  await audit(actor, "DPIA_SAFEGUARD_DONE", "B6Dpia", id, {
    code: d.code,
    index,
    residual: res.score,
  });
  return { residualScore: res.score, residualLevel: res.level };
}
export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  may(DPR_DECIDE, actor, "Only the Principal or Deputy Principal decides a DPIA.");
  const d = await prisma.b6Dpia.findUnique({ where: { id } });
  if (!d) fail(404, "That DPIA does not exist.");
  if (!["assessed", "review_due"].includes(d.status)) fail(409, `This DPIA is ${d.status}.`);
  const n = clean(note);
  if (!approve && n.length < 15) fail(400, "Say why it is refused (15 characters or more).");
  if (approve) {
    const bad = R.approvalProblem(
      d.residualLevel,
      actor.role,
      n,
      d.ownerId,
      actor.id,
      mits(d.mitigations),
    );
    if (bad) fail(d.ownerId === actor.id || bad.includes("Principal only") ? 403 : 400, bad);
  }
  const now = new Date();
  await prisma.b6Dpia.update({
    where: { id },
    data: approve
      ? {
          status: "approved",
          approvedById: actor.id,
          approvedAt: now,
          decisionNote: n || null,
          nextReviewAt: R.nextReview(now, d.residualLevel),
        }
      : { status: "rejected", decisionNote: n },
  });
  await audit(actor, approve ? "DPIA_APPROVED" : "DPIA_REFUSED", "B6Dpia", id, {
    code: d.code,
    residual: d.residualLevel,
  });
  await notify(
    [d.ownerId],
    approve ? "DPIA approved" : "DPIA refused",
    approve
      ? `${d.code} is approved. Next review ${R.nextReview(now, d.residualLevel).toISOString().slice(0, 10)}.`
      : `${d.code} was refused: ${n}`,
  );
  return { ok: true };
}
/** DPR-037: record that something changed. An approved DPIA goes back for review; the owner is told. */
export async function reportChange(actor: Actor, id: string, change: string, note: string) {
  work(actor);
  const c = R.CHANGES.find((x) => x.id === change);
  if (!c) fail(400, "Choose what changed.");
  if (clean(note).length < 15) fail(400, "Describe the change (15 characters or more).");
  const d = await prisma.b6Dpia.findUnique({ where: { id } });
  if (!d) fail(404, "That DPIA does not exist.");
  if (d.status !== "approved") fail(409, "Only an approved DPIA is sent back for review.");
  await prisma.b6Dpia.update({
    where: { id },
    data: { status: "review_due", nextReviewAt: new Date() },
  });
  await audit(actor, "DPIA_REVIEW_TRIGGERED", "B6Dpia", id, {
    code: d.code,
    change,
    note: clean(note),
  });
  await notify([d.ownerId], `DPIA needs review: ${d.title}`, `${c.label}. ${clean(note)}`);
  return { status: "review_due" };
}
/** Daily job (or a button): approved DPIAs whose review date has passed go back to review_due. */
export async function sweepReviews(actor: Actor) {
  work(actor);
  const due = await prisma.b6Dpia.findMany({
    where: { status: "approved", nextReviewAt: { lt: new Date() } },
  });
  for (const d of due) {
    await prisma.b6Dpia.update({ where: { id: d.id }, data: { status: "review_due" } });
    await notify([d.ownerId], `DPIA review due: ${d.title}`, `${d.code} is past its review date.`);
  }
  await audit(actor, "DPIA_REVIEW_SWEEP", "B6Dpia", actor.id, { count: due.length });
  return { moved: due.length };
}
