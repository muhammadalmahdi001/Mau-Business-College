// B6 DPR-004 lawful-basis register (draft -> approved by someone other than the owner -> retired, reviewed yearly)
// and DPR-007 purpose-specific collection control: purposeAllowed() is the gate other services call before they collect data for a purpose.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { DPR_DECIDE, DPR_READ, DPR_WORK } from "./b4-dpr-service.js";
import { addDays, may, nextCode, names, clean } from "./b6-util.js";
import * as R from "./b6-lbs-rules.js";

const read = (a: Actor) =>
  may(
    DPR_READ,
    a,
    "The lawful-basis register is for the data protection team, the Principal and auditors.",
  );
const work = (a: Actor) => may(DPR_WORK, a, "Auditors can read the register but not change it.");

export async function options(actor: Actor) {
  read(actor);
  return {
    bases: R.BASES,
    categories: R.CATEGORIES.map((c) => ({
      id: c,
      label: c.replace(/_/g, " "),
      sensitive: R.SENSITIVE.has(c),
    })),
    groups: R.GROUPS,
    points: R.COLLECTION_POINTS,
    canWork: DPR_WORK.includes(actor.role as never),
    canApprove: DPR_DECIDE.includes(actor.role as never),
  };
}
const shape = (e: any, who: Map<string, any>, now: Date) => ({
  id: e.id,
  code: e.code,
  activity: e.activity,
  purpose: e.purpose,
  basis: e.basis,
  basisLabel: R.BASES.find((b) => b.id === e.basis)?.label ?? e.basis,
  basisNote: e.basisNote,
  dataCategories: names(e.dataCategories),
  subjectGroups: names(e.subjectGroups),
  special: e.special,
  childrenData: e.childrenData,
  status: e.status,
  owner: nameOf(who, e.ownerId),
  approvedBy: e.approvedById ? nameOf(who, e.approvedById) : null,
  approvedAt: e.approvedAt,
  reviewDue: e.reviewDue,
  review: R.dueState(e.reviewDue, now),
});
export async function register(actor: Actor, status?: string) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6LawfulBasis.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: "asc" }, { activity: "asc" }],
    take: 300,
  });
  const who = await people(rows.flatMap((r) => [r.ownerId, r.approvedById ?? ""]).filter(Boolean));
  const items = rows.map((r) => shape(r, who, now));
  const cov = R.coverage([...R.COLLECTION_POINTS], rows);
  return {
    items,
    coverage: cov,
    tally: {
      draft: rows.filter((r) => r.status === "draft").length,
      approved: rows.filter((r) => r.status === "approved").length,
      reviewDue: items.filter((i) => i.status === "approved" && i.review !== "ok").length,
      special: rows.filter((r) => r.special && r.status === "approved").length,
    },
  };
}
export async function create(actor: Actor, i: R.Draft) {
  work(actor);
  const d = {
    activity: clean(i.activity),
    purpose: clean(i.purpose),
    basis: i.basis,
    basisNote: clean(i.basisNote),
    dataCategories: [...new Set(i.dataCategories)],
    subjectGroups: [...new Set(i.subjectGroups)],
  };
  const bad = R.problem(d);
  if (bad) fail(400, bad);
  const dup = await prisma.b6LawfulBasis.findFirst({
    where: {
      activity: { equals: d.activity, mode: "insensitive" },
      purpose: { equals: d.purpose, mode: "insensitive" },
      status: { in: ["draft", "approved"] },
    },
  });
  if (dup) fail(409, `${dup.code} already records this activity and purpose.`);
  const now = new Date();
  const row = await prisma.b6LawfulBasis.create({
    data: {
      code: await nextCode("b6LawfulBasis", "LBR", now),
      ...d,
      dataCategories: d.dataCategories as never,
      subjectGroups: d.subjectGroups as never,
      special: R.isSpecial(d.dataCategories),
      childrenData: R.involvesChildren(d.subjectGroups),
      ownerId: actor.id,
      reviewDue: R.reviewDue(now),
    },
  });
  await audit(actor, "LAWFUL_BASIS_DRAFTED", "B6LawfulBasis", row.id, {
    code: row.code,
    basis: d.basis,
    special: row.special,
  });
  const deciders = await prisma.user.findMany({
    where: { role: { in: [...DPR_DECIDE] as never[] }, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    deciders.map((u) => u.id),
    `Lawful basis to approve: ${row.activity}`,
    `${row.code} is waiting for approval in the lawful-basis register.`,
  );
  return { id: row.id, code: row.code };
}
export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  may(DPR_DECIDE, actor, "Only the Principal or Deputy Principal approves a lawful basis.");
  const e = await prisma.b6LawfulBasis.findUnique({ where: { id } });
  if (!e) fail(404, "That entry does not exist.");
  if (e.status !== "draft") fail(409, `This entry is already ${e.status}.`);
  if (e.ownerId === actor.id)
    fail(403, "You cannot approve an entry you drafted. Ask another approver.");
  if (!approve && clean(note).length < 10)
    fail(400, "Say why it is not approved (10 characters or more).");
  const now = new Date();
  await prisma.b6LawfulBasis.update({
    where: { id },
    data: approve
      ? { status: "approved", approvedById: actor.id, approvedAt: now, reviewDue: R.reviewDue(now) }
      : { status: "retired" },
  });
  await audit(
    actor,
    approve ? "LAWFUL_BASIS_APPROVED" : "LAWFUL_BASIS_REFUSED",
    "B6LawfulBasis",
    id,
    { code: e.code, note: approve ? null : clean(note) },
  );
  await notify(
    [e.ownerId],
    approve ? "Lawful basis approved" : "Lawful basis not approved",
    approve ? `${e.code} is approved.` : `${e.code} was not approved: ${clean(note)}`,
  );
  return { ok: true };
}
export async function review(actor: Actor, id: string, note: string) {
  work(actor);
  const e = await prisma.b6LawfulBasis.findUnique({ where: { id } });
  if (!e) fail(404, "That entry does not exist.");
  if (e.status !== "approved") fail(409, "Only an approved entry is reviewed.");
  if (clean(note).length < 15) fail(400, "Say what you checked (15 characters or more).");
  const now = new Date();
  await prisma.b6LawfulBasis.update({ where: { id }, data: { reviewDue: R.reviewDue(now) } });
  await audit(actor, "LAWFUL_BASIS_REVIEWED", "B6LawfulBasis", id, {
    code: e.code,
    note: clean(note),
  });
  return { reviewDue: R.reviewDue(now) };
}
export async function retire(actor: Actor, id: string, reason: string) {
  may(DPR_DECIDE, actor, "Only the Principal or Deputy Principal retires an entry.");
  const e = await prisma.b6LawfulBasis.findUnique({ where: { id } });
  if (!e) fail(404, "That entry does not exist.");
  if (e.status === "retired") fail(409, "It is already retired.");
  if (clean(reason).length < 10) fail(400, "Say why it is retired (10 characters or more).");
  await prisma.b6LawfulBasis.update({ where: { id }, data: { status: "retired" } });
  await audit(actor, "LAWFUL_BASIS_RETIRED", "B6LawfulBasis", id, {
    code: e.code,
    reason: clean(reason),
  });
  return { ok: true };
}
/** DPR-007: asked by a service (or a person testing) before data is collected. Always leaves an audit entry when refused. */
export async function purposeAllowed(activity: string, purpose: string, categories: string[]) {
  const e = await prisma.b6LawfulBasis.findFirst({
    where: { activity: { equals: activity, mode: "insensitive" }, status: "approved" },
    orderBy: { approvedAt: "desc" },
  });
  const entry = e
    ? {
        id: e.id,
        code: e.code,
        activity: e.activity,
        purpose: e.purpose,
        basis: e.basis,
        status: e.status,
        dataCategories: names(e.dataCategories),
      }
    : null;
  return R.purposeVerdict(entry, purpose, categories);
}
export async function checkPurpose(
  actor: Actor,
  i: { activity: string; purpose: string; categories: string[] },
) {
  read(actor);
  const v = await purposeAllowed(i.activity, i.purpose, i.categories);
  if (!v.allowed)
    await audit(actor, "PURPOSE_CHECK_REFUSED", "B6LawfulBasis", actor.id, {
      activity: i.activity,
      purpose: clean(i.purpose),
      extra: v.extra,
    });
  return v;
}
export async function overdueReminders(actor: Actor) {
  work(actor);
  const now = new Date();
  const due = await prisma.b6LawfulBasis.findMany({
    where: { status: "approved", reviewDue: { lt: addDays(now, 30) } },
  });
  const owners = [...new Set(due.map((d) => d.ownerId))];
  await Promise.all(
    owners.map((o) =>
      notify(
        [o],
        "Lawful basis review due",
        `${due
          .filter((d) => d.ownerId === o)
          .map((d) => d.code)
          .join(", ")} need their yearly review.`,
      ),
    ),
  );
  await audit(actor, "LAWFUL_BASIS_REMINDERS", "B6LawfulBasis", actor.id, { count: due.length });
  return { reminded: owners.length, entries: due.length };
}
