// B6 survey engine: ALU-004 graduate surveys, CAR-005 graduate-outcome surveys, CAR-010 career-programme evaluations.
// The career officer drafts from a template and publishes; publishing invites everyone in the audience who has not opted out of surveys
// (an invite is always visible in the portal; only the notification respects preferences). Results are aggregate-only: groups under five are hidden,
// and an anonymous survey never stores who answered.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { alumniUserIds } from "./b6-org.js";
import { decideMany } from "./b6-pref-service.js";
import * as R from "./b6-srv-rules.js";

export const MANAGERS = ["CAREER_OFFICER", "SUPER_ADMIN"] as const;
export const READERS = [
  ...MANAGERS,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "REGISTRAR",
  "AUDITOR",
] as const;
export const RESPONDENTS = ["ALUMNUS", "STUDENT"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayRead = (a: Actor) => {
  if (!isIn(READERS, a.role)) fail(403, "Not available for your role.");
};
const mayManage = (a: Actor) => {
  if (!isIn(MANAGERS, a.role)) fail(403, "Only the career officer can change surveys.");
};

export async function options(actor: Actor) {
  mayRead(actor);
  const progs = await prisma.programme.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
    take: 200,
  });
  return {
    kinds: R.KINDS,
    types: R.QTYPES,
    minCell: R.MIN_CELL,
    employment: R.EMPLOYMENT,
    programmes: progs,
    canManage: isIn(MANAGERS, actor.role),
    templates: Object.fromEntries(R.KINDS.map((k) => [k.id, R.template(k.id)])),
  };
}
const shape = (s: any, who: Map<string, any>, extra: Record<string, unknown> = {}) => ({
  id: s.id,
  code: s.code,
  kind: s.kind,
  title: s.title,
  intro: s.intro,
  audience: s.audience,
  cohortYears: s.cohortYears as number[],
  programmeIds: s.programmeIds as string[],
  questions: s.questions as R.Q[],
  anonymous: s.anonymous,
  status: s.status,
  opensAt: s.opensAt,
  closesAt: s.closesAt,
  createdBy: nameOf(who, s.createdById),
  publishedAt: s.publishedAt,
  closedAt: s.closedAt,
  createdAt: s.createdAt,
  ...extra,
});
export async function list(actor: Actor, kind?: string) {
  mayRead(actor);
  const rows = await prisma.b6Survey.findMany({
    where: kind ? { kind } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const ids = rows.map((r) => r.id);
  const [who, inv, resp] = await Promise.all([
    people(rows.map((r) => r.createdById)),
    prisma.b6SurveyInvite.groupBy({ by: ["surveyId"], _count: { _all: true } }),
    prisma.b6SurveyResponse.groupBy({
      by: ["surveyId"],
      where: { surveyId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const im = new Map(inv.map((i) => [i.surveyId, i._count._all]));
  const rm = new Map(resp.map((i) => [i.surveyId, i._count._all]));
  return {
    items: rows.map((r) =>
      shape(r, who, {
        invited: im.get(r.id) ?? 0,
        responded: rm.get(r.id) ?? 0,
        rate: R.responseRate(im.get(r.id) ?? 0, rm.get(r.id) ?? 0),
      }),
    ),
  };
}
export async function create(
  actor: Actor,
  i: {
    kind: string;
    title: string;
    intro: string;
    anonymous: boolean;
    cohortYears: number[];
    programmeIds: string[];
    questions: R.Q[];
    opensAt: Date | null;
    closesAt: Date | null;
  },
) {
  mayManage(actor);
  const k = R.KINDS.find((x) => x.id === i.kind);
  if (!k) fail(400, "Choose the kind of survey.");
  const bad = R.surveyProblem(
    {
      kind: i.kind,
      title: i.title,
      intro: i.intro,
      audience: k.audience,
      opensAt: i.opensAt,
      closesAt: i.closesAt,
    },
    new Date(),
  );
  if (bad) fail(400, bad);
  const qp = R.questionProblems(i.questions, i.kind);
  if (qp.length) fail(400, qp[0]);
  const n =
    (await prisma.b6Survey.count({
      where: { createdAt: { gte: new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const row = await prisma.b6Survey.create({
    data: {
      code: R.surveyCode(n, new Date()),
      kind: i.kind,
      title: i.title.trim(),
      intro: i.intro.trim(),
      audience: k.audience,
      cohortYears: i.cohortYears as never,
      programmeIds: i.programmeIds as never,
      questions: i.questions as never,
      anonymous: i.anonymous,
      opensAt: i.opensAt,
      closesAt: i.closesAt,
      createdById: actor.id,
    },
  });
  await audit(actor, "SURVEY_DRAFTED", "B6Survey", row.id, {
    code: row.code,
    kind: i.kind,
    questions: i.questions.length,
  });
  return { id: row.id, code: row.code };
}
export async function update(
  actor: Actor,
  id: string,
  i: Partial<{
    title: string;
    intro: string;
    anonymous: boolean;
    cohortYears: number[];
    programmeIds: string[];
    questions: R.Q[];
    opensAt: Date | null;
    closesAt: Date | null;
  }>,
) {
  mayManage(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  if (s.status !== "draft")
    fail(
      409,
      "Only a draft can be edited. Once published the questions are fixed so answers stay comparable.",
    );
  const merged = {
    kind: s.kind,
    title: i.title ?? s.title,
    intro: i.intro ?? s.intro,
    audience: s.audience,
    opensAt: i.opensAt === undefined ? s.opensAt : i.opensAt,
    closesAt: i.closesAt === undefined ? s.closesAt : i.closesAt,
  };
  const bad = R.surveyProblem(merged, new Date());
  if (bad) fail(400, bad);
  if (i.questions) {
    const qp = R.questionProblems(i.questions, s.kind);
    if (qp.length) fail(400, qp[0]);
  }
  await prisma.b6Survey.update({
    where: { id },
    data: {
      title: merged.title.trim(),
      intro: merged.intro.trim(),
      opensAt: merged.opensAt,
      closesAt: merged.closesAt,
      ...(i.anonymous !== undefined && { anonymous: i.anonymous }),
      ...(i.cohortYears && { cohortYears: i.cohortYears as never }),
      ...(i.programmeIds && { programmeIds: i.programmeIds as never }),
      ...(i.questions && { questions: i.questions as never }),
    },
  });
  await audit(actor, "SURVEY_EDITED", "B6Survey", id, {});
  return { ok: true };
}
export async function discard(actor: Actor, id: string) {
  mayManage(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  if (s.status !== "draft")
    fail(409, "Only a draft can be deleted. Close a published survey instead.");
  await prisma.b6Survey.delete({ where: { id } });
  await audit(actor, "SURVEY_DISCARDED", "B6Survey", id, { code: s.code });
  return { ok: true };
}
async function audienceOf(s: {
  audience: string;
  cohortYears: unknown;
  programmeIds: unknown;
}): Promise<string[]> {
  const years = s.cohortYears as number[];
  const progs = s.programmeIds as string[];
  if (s.audience === "alumni")
    return (await alumniUserIds({ graduationYears: years, programmeIds: progs })).map((a) => a.id);
  const rows = await prisma.student.findMany({
    where: {
      academicStatus: { in: ["ACTIVE", "GRADUATED"] },
      ...(progs.length ? { programmeId: { in: progs } } : {}),
    },
    select: { userId: true },
    take: 5000,
  });
  return rows.map((r) => r.userId);
}
/** Number of people a survey would reach, shown before publishing. */
export async function reach(actor: Actor, id: string) {
  mayRead(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  const ids = await audienceOf(s);
  const dec = await decideMany(ids, "survey");
  const quiet = [...dec.values()].filter((d) => !d.allow).length;
  return { invitees: ids.length, willBeNotified: ids.length - quiet, noNotification: quiet };
}
export async function publish(actor: Actor, id: string) {
  mayManage(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  if (s.status !== "draft") fail(409, `A ${s.status} survey cannot be published.`);
  const bad = R.surveyProblem(
    {
      kind: s.kind,
      title: s.title,
      intro: s.intro,
      audience: s.audience,
      opensAt: s.opensAt,
      closesAt: s.closesAt,
    },
    new Date(),
  );
  if (bad) fail(400, bad);
  if (!s.closesAt) fail(400, "Set a closing date before publishing.");
  const qp = R.questionProblems(s.questions as R.Q[], s.kind);
  if (qp.length) fail(400, qp[0]);
  const ids = await audienceOf(s);
  if (!ids.length) fail(409, "Nobody matches this audience yet, so there is no one to invite.");
  await prisma.b6SurveyInvite.createMany({
    data: ids.map((userId) => ({ surveyId: id, userId })),
    skipDuplicates: true,
  });
  await prisma.b6Survey.update({
    where: { id },
    data: { status: "open", publishedAt: new Date(), opensAt: s.opensAt ?? new Date() },
  });
  const dec = await decideMany(ids, "survey");
  const notifyIds = ids.filter((u) => dec.get(u)?.allow);
  await notify(
    notifyIds,
    `Survey: ${s.title}`,
    `You are invited to a short survey. It closes on ${s.closesAt.toDateString()}. Open Surveys in your portal.`,
  );
  await audit(actor, "SURVEY_PUBLISHED", "B6Survey", id, {
    code: s.code,
    invited: ids.length,
    notified: notifyIds.length,
  });
  return { invited: ids.length, notified: notifyIds.length };
}
export async function remind(actor: Actor, id: string) {
  mayManage(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  if (s.status !== "open") fail(409, "Reminders go out only while a survey is open.");
  const open = await prisma.b6SurveyInvite.findMany({ where: { surveyId: id, respondedAt: null } });
  const now = new Date();
  const due = open.filter((i) => !R.reminderProblem(i, now));
  if (!due.length)
    fail(409, "Nobody can be reminded yet: reminders are at least 5 days apart, two at most.");
  const dec = await decideMany(
    due.map((d) => d.userId),
    "survey",
  );
  const go = due.filter((d) => dec.get(d.userId)?.allow);
  await notify(
    go.map((d) => d.userId),
    `Reminder: ${s.title}`,
    "Your answers help us improve. The survey is still open.",
  );
  await prisma.b6SurveyInvite.updateMany({
    where: { id: { in: due.map((d) => d.id) } },
    data: { remindedAt: now, reminders: { increment: 1 } },
  });
  await audit(actor, "SURVEY_REMINDED", "B6Survey", id, {
    reminded: go.length,
    skipped: due.length - go.length,
  });
  return { reminded: go.length, skippedByPreference: due.length - go.length };
}
export async function close(actor: Actor, id: string) {
  mayManage(actor);
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  if (s.status !== "open") fail(409, "Only an open survey can be closed.");
  await prisma.b6Survey.update({ where: { id }, data: { status: "closed", closedAt: new Date() } });
  await audit(actor, "SURVEY_CLOSED", "B6Survey", id, { code: s.code });
  return { ok: true };
}
/** A survey whose closing date has passed is closed the next time anyone looks at it, so results never include late answers. */
async function autoClose() {
  await prisma.b6Survey.updateMany({
    where: { status: "open", closesAt: { lt: new Date() } },
    data: { status: "closed", closedAt: new Date() },
  });
}

export async function results(actor: Actor, id: string) {
  mayRead(actor);
  await autoClose();
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  const [rs, invited, responded, progs] = await Promise.all([
    prisma.b6SurveyResponse.findMany({
      where: { surveyId: id },
      select: { answers: true, programmeId: true, cohortYear: true },
    }),
    prisma.b6SurveyInvite.count({ where: { surveyId: id } }),
    prisma.b6SurveyInvite.count({ where: { surveyId: id, respondedAt: { not: null } } }),
    prisma.programme.findMany({ select: { id: true, name: true } }),
  ]);
  const pm = new Map(progs.map((p) => [p.id, p.name]));
  const resp: R.Resp[] = rs.map((r) => ({
    answers: r.answers as R.Cleaned,
    programmeId: r.programmeId,
    cohortYear: r.cohortYear,
  }));
  const qs = s.questions as R.Q[];
  await audit(actor, "SURVEY_RESULTS_VIEWED", "B6Survey", id, { code: s.code });
  return {
    survey: {
      id: s.id,
      code: s.code,
      title: s.title,
      kind: s.kind,
      status: s.status,
      anonymous: s.anonymous,
      closesAt: s.closesAt,
    },
    invited,
    responded: rs.length,
    rate: R.responseRate(invited, responded),
    minCell: R.MIN_CELL,
    hidden: rs.length < R.MIN_CELL,
    questions: R.summarise(qs, resp, s.anonymous),
    outcomes:
      s.kind === "graduate_outcome"
        ? {
            overall: R.outcomes(resp),
            byProgramme: R.outcomesBy(resp, "programmeId").map((g) => ({
              ...g,
              label: pm.get(g.key) ?? "Not recorded",
            })),
            byYear: R.outcomesBy(resp, "cohortYear"),
          }
        : null,
  };
}
export async function resultsCsv(actor: Actor, id: string) {
  const r = await results(actor, id);
  const esc = (v: unknown) => {
    const t = String(v ?? "");
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const rows: string[][] = [["Question", "Answer", "Count", "Percent"]];
  for (const q of r.questions) {
    if (q.options)
      for (const o of q.options) rows.push([q.prompt, o.label, String(o.n), String(o.pct)]);
    else if (q.mean !== undefined)
      rows.push(
        [q.prompt, "mean", String(q.mean), ""],
        [q.prompt, "median", String(q.median ?? ""), ""],
      );
    else if (q.yes !== undefined)
      rows.push([q.prompt, "yes", String(q.yes), ""], [q.prompt, "no", String(q.no ?? 0), ""]);
  }
  return {
    filename: `${r.survey.code}-results.csv`,
    csv: rows.map((x) => x.map(esc).join(",")).join("\n"),
  };
}

// ---- respondent side
export async function mine(actor: Actor) {
  if (!isIn(RESPONDENTS, actor.role)) fail(403, "Surveys are sent to alumni and students.");
  await autoClose();
  const inv = await prisma.b6SurveyInvite.findMany({
    where: { userId: actor.id },
    orderBy: { invitedAt: "desc" },
    take: 100,
  });
  const ss = await prisma.b6Survey.findMany({ where: { id: { in: inv.map((i) => i.surveyId) } } });
  const sm = new Map(ss.map((s) => [s.id, s]));
  return {
    items: inv
      .map((i) => {
        const s = sm.get(i.surveyId);
        return s
          ? {
              id: s.id,
              title: s.title,
              kind: s.kind,
              intro: s.intro,
              closesAt: s.closesAt,
              anonymous: s.anonymous,
              state: i.respondedAt ? "done" : s.status === "open" ? "open" : "closed",
              respondedAt: i.respondedAt,
              questions: (s.questions as R.Q[]).length,
            }
          : null;
      })
      .filter(Boolean),
  };
}
export async function form(actor: Actor, id: string) {
  if (!isIn(RESPONDENTS, actor.role)) fail(403, "Surveys are sent to alumni and students.");
  await autoClose();
  const inv = await prisma.b6SurveyInvite.findUnique({
    where: { surveyId_userId: { surveyId: id, userId: actor.id } },
  });
  if (!inv) fail(404, "You were not invited to this survey.");
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  return {
    id: s.id,
    title: s.title,
    intro: s.intro,
    anonymous: s.anonymous,
    closesAt: s.closesAt,
    questions: s.questions as R.Q[],
    state: inv.respondedAt ? "done" : s.status === "open" ? "open" : "closed",
    privacy: s.anonymous
      ? "Your answers are stored without your name. We can see that you took part, not what you said."
      : "Your answers are linked to your record so results can be broken down by programme. Only groups of five or more are ever shown.",
  };
}
export async function respond(actor: Actor, id: string, answers: Record<string, unknown>) {
  if (!isIn(RESPONDENTS, actor.role)) fail(403, "Surveys are sent to alumni and students.");
  await autoClose();
  const s = await prisma.b6Survey.findUnique({ where: { id } });
  if (!s) fail(404, "That survey does not exist.");
  const inv = await prisma.b6SurveyInvite.findUnique({
    where: { surveyId_userId: { surveyId: id, userId: actor.id } },
  });
  if (!inv) fail(403, "You were not invited to this survey.");
  if (s.status !== "open") fail(409, "This survey is closed.");
  if (inv.respondedAt) fail(409, "You have already answered this survey. Thank you.");
  const { clean, problems } = R.checkAnswers(s.questions as R.Q[], answers);
  if (problems.length) fail(400, problems[0]);
  const prof = await prisma.b6AlumniProfile.findUnique({
    where: { userId: actor.id },
    select: { graduationYear: true, programmeId: true },
  });
  const stu = await prisma.student.findUnique({
    where: { userId: actor.id },
    select: { programmeId: true },
  });
  // the invite is claimed first (guarded by respondedAt = null) so a double click cannot store two answers
  const claimed = await prisma.b6SurveyInvite.updateMany({
    where: { id: inv.id, respondedAt: null },
    data: { respondedAt: new Date() },
  });
  if (!claimed.count) fail(409, "You have already answered this survey. Thank you.");
  await prisma.b6SurveyResponse.create({
    data: {
      surveyId: id,
      respondentId: s.anonymous ? null : actor.id,
      cohortYear: prof?.graduationYear ?? null,
      programmeId: prof?.programmeId ?? stu?.programmeId ?? null,
      answers: clean as never,
    },
  });
  await audit(actor, "SURVEY_ANSWERED", "B6Survey", id, s.anonymous ? {} : { by: actor.id });
  return { ok: true };
}
