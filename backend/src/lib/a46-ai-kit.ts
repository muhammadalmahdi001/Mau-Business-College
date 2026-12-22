// A46 AI — shared plumbing for the AI generators: who may use them, how a course's authorised content is gathered and cleaned, one model call through the gateway with a run log, and the submit-to-approval step. Each feature still has its own service; this file holds no feature rules.
export * from "./a45-ai-kit.js";
import { prisma } from "./prisma.js";
import { callAiModel, type AiCallParams, type AiCallResult } from "./ai-gateway.js";
import { hasUserPermission } from "./permissions.js";
import * as injection from "./ai-retrieved-content-injection-service.js";
import * as authorised from "./ai-authorized-resources-service.js";
import {
  fail,
  audit,
  mustTeachCourse,
  mustOpenCourse,
  j,
  bounded,
  type Actor,
} from "./a45-ai-kit.js";
import { bm25Search, stems, type Parsed, type SourceText } from "./a46-ai-rules.js";
import { approvable, isAssessmentType, isPlanType } from "./a46-ai2-rules.js";

export type Ask = (p: AiCallParams) => Promise<AiCallResult>;
export const defaultAsk: Ask = (p) => callAiModel(p);
export const TEACH_CODES = [
  "TRAINER",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "EXAMINATION_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
] as const;
export const LEARNER_CODES = [
  "STUDENT",
  "TRAINER",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
] as const;
export const REVIEW_CODES = [
  "TRAINER",
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;

/** Trainer-side generators: the person must be allowed trainer AI help and teach (or oversee) the course. */
export async function mustGenerate(actor: Actor, courseId: string) {
  if (!(await hasUserPermission(actor.id, actor.role, "AI", "TRAINER_ASSIST").catch(() => false)))
    fail(403, "AI drafting is not switched on for your role.");
  await mustTeachCourse(actor, courseId);
}
/** Learner-side helpers: the person must be allowed AI practice help and be able to open the course. */
export async function mustUseLearnerAi(actor: Actor, courseId: string) {
  if (!(await hasUserPermission(actor.id, actor.role, "AI", "PRACTICE_GENERATOR").catch(() => false)))
    fail(403, "AI study help is not switched on for your role.");
  await mustOpenCourse(actor, courseId);
}

export type Gathered = {
  sources: SourceText[];
  dropped: { title: string; reason: string }[];
  systemSuffix: string;
  plain: string;
  refs: { n: number; type: string; id: string; title: string }[];
};
/** Gathers a course's published lessons and approved knowledge entries, keeps only what the role may give to AI, drops hostile text, and numbers the rest. */
export async function courseSources(
  actor: Actor,
  courseId: string,
  opts: { topic?: string; lessonIds?: string[]; max?: number; maxChars?: number } = {},
): Promise<Gathered> {
  const verdict = await authorised.decide(actor.role, "course_content");
  if (!verdict.allowed) fail(403, "AI may not use course content for your role.");
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true, title: true },
  });
  if (!course) return fail(404, "Course not found.");
  const [lessons, entries] = await Promise.all([
    prisma.lesson.findMany({
      where: {
        module: { courseId },
        isPublished: true,
        approvalStatus: "approved",
        ...(opts.lessonIds?.length ? { id: { in: opts.lessonIds } } : {}),
      },
      select: { id: true, title: true, contentBody: true },
      take: 200,
    }),
    prisma.knowledgeBaseEntry.findMany({
      where: { unitId: course.unitId, isApproved: true },
      select: { id: true, title: true, summary: true },
      take: 200,
    }),
  ]);
  let pool = [
    ...lessons
      .filter((l) => (l.contentBody ?? "").trim().length > 20)
      .map((l) => ({ id: l.id, type: "lesson", title: l.title, text: l.contentBody ?? "" })),
    ...entries.map((e) => ({ id: e.id, type: "knowledge", title: e.title, text: e.summary })),
  ];
  if (opts.topic && !opts.lessonIds?.length) {
    const hits = bm25Search(pool, opts.topic, { fuzzy: true, limit: opts.max ?? 6 });
    const keep = new Set(hits.map((h) => `${h.type}:${h.id}`));
    pool = pool.filter((p) => keep.has(`${p.type}:${p.id}`));
  }
  pool = pool.slice(0, opts.max ?? 8);
  const clean = await injection.sanitize(
    actor.id,
    `a46:${courseId}`,
    pool.map((p) => ({ title: p.title, text: p.text.slice(0, opts.maxChars ?? 6000) })),
  );
  const sources: SourceText[] = [];
  const refs: Gathered["refs"] = [];
  for (const s of clean.sources) {
    const orig = pool.find((p) => p.title === s.title);
    const n = sources.length + 1;
    sources.push({
      n,
      title: s.title,
      text: s.wrapped.replace(/^<<SOURCE \d+[^>]*>>\n?/, "").replace(/\n?<<END SOURCE \d+>>$/, ""),
    });
    refs.push({ n, type: orig?.type ?? "lesson", id: orig?.id ?? "", title: s.title });
  }
  return {
    sources,
    dropped: clean.dropped,
    systemSuffix: clean.systemSuffix,
    plain: sources.map((s) => s.text).join("\n"),
    refs,
  };
}

export type ModelOut = { text: string; disclosure: string | null; cached: boolean };
export async function logGeneration(row: {
  code: string;
  userId: string;
  courseId?: string | null;
  outcome: string;
  reason?: string | null;
  promptChars: number;
  responseChars: number;
  problems?: string[];
  approvalId?: string | null;
  used?: number;
  dropped?: number;
}) {
  try {
    return await prisma.a46AiGeneration.create({
      data: {
        code: row.code,
        userId: row.userId,
        courseId: row.courseId ?? null,
        outcome: row.outcome,
        reason: row.reason ?? null,
        promptChars: row.promptChars,
        responseChars: row.responseChars,
        problems: j(row.problems ?? []),
        approvalId: row.approvalId ?? null,
        sourcesUsed: row.used ?? 0,
        sourcesDropped: row.dropped ?? 0,
      },
    });
  } catch {
    return null;
  }
}
/** One call through the gateway (so every A45 policy applies). A refusal or provider failure becomes a clear error and a log row. */
export async function callModel(o: {
  actor: Actor;
  code: string;
  feature: string;
  courseId?: string | null;
  system: string;
  prompt: string;
  maxTokens?: number;
  contentType?: string;
  contentRef?: string | null;
  ask?: Ask;
  cacheSafe?: boolean;
  personalised?: boolean;
  screenInput?: string;
  used?: number;
  dropped?: number;
}): Promise<ModelOut> {
  const ask = o.ask ?? defaultAsk;
  const r = await ask({
    feature: o.feature,
    userId: o.actor.id,
    role: o.actor.role,
    system: o.system,
    messages: [{ role: "user", content: o.prompt }],
    maxTokens: o.maxTokens ?? 1800,
    courseId: o.courseId ?? null,
    contentType: o.contentType,
    contentRef: o.contentRef ?? null,
    cacheSafe: o.cacheSafe,
    personalised: o.personalised,
    screenInput: o.screenInput,
  });
  const chars = o.system.length + o.prompt.length;
  if (!r.ok) {
    await logGeneration({
      code: o.code,
      userId: o.actor.id,
      courseId: o.courseId,
      outcome: r.reason,
      reason: r.message.slice(0, 200),
      promptChars: chars,
      responseChars: 0,
      used: o.used,
      dropped: o.dropped,
    });
    return fail(r.reason === "quota_exceeded" || r.reason === "overloaded" ? 429 : 503, r.message);
  }
  return { text: r.text, disclosure: r.disclosure ?? null, cached: !!r.cached };
}

export type SubmitIn = {
  kind: "plan" | "assessment" | "content";
  code: string;
  contentType: string;
  courseId?: string | null;
  contentRef?: string | null;
  forUserId?: string | null;
  title: string;
  draft: unknown;
  disclosure?: string | null;
};
/** Puts a draft in the approval queue as `draft`. Nothing here reaches learners; AI095 and AI096 decide. */
export async function submitDraft(actor: Actor, s: SubmitIn) {
  if (s.kind === "assessment" && !isAssessmentType(s.contentType))
    fail(500, `${s.contentType} is not an assessment content type.`);
  if (s.kind === "plan" && !isPlanType(s.contentType))
    fail(500, `${s.contentType} is not a plan content type.`);
  return prisma.a46AiApproval.create({
    data: {
      kind: s.kind,
      code: s.code,
      contentType: s.contentType,
      contentRef: s.contentRef ?? null,
      courseId: s.courseId ?? null,
      forUserId: s.forUserId ?? null,
      title: s.title.slice(0, 160),
      draft: j(s.draft),
      disclosure: s.disclosure ?? null,
      requestedById: actor.id,
      status: "draft",
    },
  });
}
export type GenerateIn<T> = {
  actor: Actor;
  code: string;
  courseId: string;
  kind: SubmitIn["kind"];
  contentType: string;
  title: string;
  feature?: string;
  topic?: string;
  lessonIds?: string[];
  maxTokens?: number;
  ask?: Ask;
  forUserId?: string | null;
  build: (g: Gathered) => { system: string; prompt: string };
  parse: (text: string, sourcesPlain: string) => Parsed<T>;
  draftOf: (v: T) => unknown;
  minSources?: number;
};
/** The shared path for every trainer-side generator: authorise → gather → call → parse → validate → queue for approval. */
export async function runGenerator<T>(o: GenerateIn<T>) {
  await mustGenerate(o.actor, o.courseId);
  const g = await courseSources(o.actor, o.courseId, { topic: o.topic, lessonIds: o.lessonIds });
  if (g.sources.length < (o.minSources ?? 1))
    return fail(
      422,
      g.dropped.length
        ? "The course material could not be used safely, so nothing was generated."
        : "There is no published course material to draw on yet. Add or publish a lesson first.",
    );
  const b = o.build(g);
  const out = await callModel({
    actor: o.actor,
    code: o.code,
    feature: o.feature ?? "trainer-assist",
    courseId: o.courseId,
    system: b.system + g.systemSuffix,
    prompt: b.prompt,
    maxTokens: o.maxTokens,
    contentType: o.contentType,
    ask: o.ask,
    used: g.sources.length,
    dropped: g.dropped.length,
  });
  const parsed = o.parse(out.text, g.plain);
  const chars = b.system.length + b.prompt.length;
  if (!parsed.ok) {
    await logGeneration({
      code: o.code,
      userId: o.actor.id,
      courseId: o.courseId,
      outcome: "invalid",
      reason: parsed.problems[0],
      promptChars: chars,
      responseChars: out.text.length,
      problems: parsed.problems,
      used: g.sources.length,
      dropped: g.dropped.length,
    });
    return fail(
      422,
      `The AI answer could not be used: ${parsed.problems.slice(0, 3).join(" ")} Try again or narrow the topic.`,
    );
  }
  const draft = o.draftOf(parsed.value);
  const blockers = approvable(o.contentType, draft);
  if (blockers.length) {
    await logGeneration({
      code: o.code,
      userId: o.actor.id,
      courseId: o.courseId,
      outcome: "invalid",
      reason: blockers[0],
      promptChars: chars,
      responseChars: out.text.length,
      problems: blockers,
      used: g.sources.length,
      dropped: g.dropped.length,
    });
    return fail(422, `The draft failed checks: ${blockers.slice(0, 3).join(" ")}`);
  }
  const ap = await submitDraft(o.actor, {
    kind: o.kind,
    code: o.code,
    contentType: o.contentType,
    courseId: o.courseId,
    title: o.title,
    draft,
    disclosure: out.disclosure,
    forUserId: o.forUserId,
  });
  await logGeneration({
    code: o.code,
    userId: o.actor.id,
    courseId: o.courseId,
    outcome: "ok",
    promptChars: chars,
    responseChars: out.text.length,
    problems: parsed.warnings,
    approvalId: ap.id,
    used: g.sources.length,
    dropped: g.dropped.length,
  });
  await audit(o.actor.id, `ai.generate.${o.code}`, "A46AiApproval", ap.id, {
    courseId: o.courseId,
    contentType: o.contentType,
  });
  return {
    approvalId: ap.id,
    status: "draft" as const,
    draft,
    warnings: parsed.warnings,
    disclosure: out.disclosure,
    sources: g.refs.map((r) => ({ n: r.n, title: r.title })),
    droppedSources: g.dropped,
    message: "Draft saved for review. Learners will not see it until a reviewer approves it.",
  };
}
export async function recentRuns(actor: Actor, code: string, limit = 20) {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "QA_OFFICER",
      "AUDITOR",
      "TRAINER",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
    ].includes(actor.role)
  )
    fail(403, "Not for your role.");
  return prisma.a46AiGeneration.findMany({
    where: { code, ...(actor.role === "TRAINER" ? { userId: actor.id } : {}) },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
  });
}
export const kb = async (courseId: string) =>
  (await prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } }))?.unitId ??
  fail(404, "Course not found.");
export { prisma, audit, mustTeachCourse, mustOpenCourse, stems };
export type { Actor };
