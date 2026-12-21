// A42 SKL — mounted at /api/registry-skl42. Practice activities of every kind, skill lessons, live helpers (spreadsheet evaluation, referencing preview, break-even, entry checks), attempts, mastery, trainer grading, accessibility adjustments, reports and the signed code-runner callback.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, STAFF_ALL } from "./a33-route-kit.js";
import { sendTable } from "../lib/a42-kit.js";
import * as core from "../lib/a42-skl-core.js";
import * as interactive from "../lib/interactive-learning-activity-service.js";
import * as dl from "../lib/digital-literacy-lessons-service.js";
import * as rs from "../lib/research-skills-lessons-service.js";
import * as ie from "../lib/information-evaluation-activity-service.js";
import * as refx from "../lib/referencing-exercise-service.js";
import * as sheet from "../lib/spreadsheet-practice-service.js";
import * as word from "../lib/word-processing-practice-service.js";
import * as slides from "../lib/presentation-practice-service.js";
import * as acct from "../lib/accounting-practice-service.js";
import * as biz from "../lib/business-planning-practice-service.js";
import * as data from "../lib/data-analysis-practice-service.js";
import * as prog from "../lib/programming-exercise-service.js";
import * as runner from "../lib/coding-assessment-integration-service.js";
import * as attempts from "../lib/practice-attempt-tracking-service.js";
import * as mastery from "../lib/skill-mastery-service.js";
import * as grading from "../lib/practice-grading-service.js";
import * as access from "../lib/practice-accessibility-service.js";
import * as reporting from "../lib/practice-reporting-service.js";
import { KINDS, type Kind } from "../lib/a42-skl-rules.js";
export const registrySkl42Router = Router();
const date = z
  .string()
  .datetime()
  .transform((v) => new Date(v));
const AUTHOR = [
  "TRAINER",
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "PRINCIPAL",
  "QA_OFFICER",
];
const create = z.object({
  title: z.string().min(3).max(160),
  instructions: z.string().min(10).max(4000),
  courseId: z.string().max(40).optional(),
  unitId: z.string().max(40).optional(),
  skill: z.string().max(40).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  config: z.record(z.unknown()),
  maxScore: z.number().positive().max(100).optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  timeLimitMins: z.number().int().min(1).max(240).nullable().optional(),
  publish: z.boolean().optional(),
});
/* authoring: one endpoint per family, the service validates the answer key for the kind */
ep(registrySkl42Router, "post", "/activities/:id", AUTHOR, create, ({ actor, id, body }) => {
  if (!(KINDS as readonly string[]).includes(id))
    throw Object.assign(new Error(`Kinds: ${KINDS.join(", ")}.`), { status: 400 });
  const b = body as never;
  return ["multiple_choice", "matching", "ordering", "fill_blank"].includes(id)
    ? interactive.create(actor, id, b)
    : id === "source_evaluation"
      ? ie.create(actor, b)
      : id === "referencing"
        ? refx.create(actor, b)
        : id === "spreadsheet"
          ? sheet.create(actor, b)
          : id === "word_processing"
            ? word.create(actor, b)
            : id === "presentation"
              ? slides.create(actor, b)
              : id === "accounting"
                ? acct.create(actor, b)
                : id === "business_plan"
                  ? biz.create(actor, b)
                  : id === "data_analysis"
                    ? data.create(actor, b)
                    : prog.create(actor, b);
});
ep(
  registrySkl42Router,
  "post",
  "/activities/:id/publish",
  AUTHOR,
  z.object({ published: z.boolean() }),
  ({ actor, id, body }) => core.setPublished(actor, id, body.published),
  200,
);
ep(registrySkl42Router, "get", "/activities", [], null, ({ actor, q }) =>
  core.list(actor, {
    kind: q("kind") as Kind | undefined,
    skill: q("skill"),
    courseId: q("courseId"),
  }),
);
ep(registrySkl42Router, "get", "/activities/:id", [], null, ({ actor, id }) =>
  core.forLearner(actor, id),
);
ep(
  registrySkl42Router,
  "post",
  "/activities/:id/attempts",
  ["STUDENT"],
  z.object({ answers: z.record(z.unknown()), startedAt: date.optional() }),
  ({ actor, id, body }) => core.submit(actor, id, body.answers, body.startedAt),
);
ep(registrySkl42Router, "get", "/activities/:id/access", ["STUDENT"], null, ({ actor, id }) =>
  access.forMe(actor, id),
);
/* live helpers */
ep(
  registrySkl42Router,
  "post",
  "/helpers/spreadsheet",
  [],
  z.object({ cells: z.record(z.union([z.string().max(300), z.number()])) }),
  async ({ body }) => sheet.evaluate(body.cells),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/reference",
  [],
  z.object({ style: z.string().max(10), source: z.record(z.unknown()) }),
  async ({ body }) => refx.preview(body.style, body.source as never),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/document",
  [],
  z.object({ text: z.string().max(100_000) }),
  async ({ body }) => word.analyse(body.text),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/journal",
  [],
  z.object({
    entries: z
      .array(
        z.object({
          date: z.string().max(20).optional(),
          narration: z.string().max(200).optional(),
          lines: z
            .array(
              z.object({
                account: z.string().max(80),
                debit: z.number().optional(),
                credit: z.number().optional(),
              }),
            )
            .max(20),
        }),
      )
      .max(100),
  }),
  async ({ body }) => acct.checkEntries(body.entries),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/break-even",
  [],
  z.object({ fixedCosts: z.number(), price: z.number(), variableCost: z.number() }),
  async ({ body }) => biz.breakEven(body.fixedCosts, body.price, body.variableCost),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/dataset",
  [],
  z.object({ dataset: z.array(z.number()).max(5000) }),
  async ({ body }) => data.describe(body.dataset),
  200,
);
ep(
  registrySkl42Router,
  "post",
  "/helpers/code-screen",
  [],
  z.object({ activityId: z.string().max(40), code: z.string().max(200_000) }),
  ({ body }) => prog.screen(body.activityId, body.code),
  200,
);
/* programming */
ep(
  registrySkl42Router,
  "post",
  "/programming/:id/submit",
  ["STUDENT"],
  z.object({ code: z.string().min(1).max(200_000), startedAt: date.optional() }),
  ({ actor, id, body }) => prog.answer(actor, id, body.code, body.startedAt),
);
ep(registrySkl42Router, "get", "/programming/attempts/:id", ["STUDENT"], null, ({ actor, id }) =>
  prog.mineStatus(actor, id),
);
ep(registrySkl42Router, "get", "/runners", ["SUPER_ADMIN", "ICT_ADMIN"], null, ({ actor }) =>
  runner.providers(actor),
);
ep(
  registrySkl42Router,
  "post",
  "/runners",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({
    name: z.string().min(2).max(60),
    endpoint: z.string().url().max(300),
    languages: z.array(z.string().max(20)).max(10).optional(),
    secretRef: z.string().max(60).optional(),
  }),
  ({ actor, body }) => runner.register(actor, body),
);
ep(
  registrySkl42Router,
  "post",
  "/runners/:id/enabled",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => runner.setEnabled(actor, id, body.enabled),
  200,
);
registrySkl42Router.post("/runner/callback", async (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : JSON.stringify(req.body ?? {});
    res.json(
      await runner.callback(
        raw,
        String(req.headers["x-signature"] ?? ""),
        req.query.provider ? String(req.query.provider) : undefined,
      ),
    );
  } catch (e) {
    const s = (e as { status?: number }).status ?? 500;
    res
      .status(s)
      .json({ message: s === 500 ? "Something went wrong on our side." : (e as Error).message });
  }
});
/* lessons */
const tracks = {
  "digital-literacy": dl,
  research: rs,
  "information-evaluation": ie.lessons,
} as const;
const track = (id: string) => (tracks as Record<string, typeof dl>)[id];
ep(registrySkl42Router, "get", "/lessons/:id", ["STUDENT"], null, ({ actor, id }) =>
  track(id)
    ? track(id).catalogue(actor)
    : Promise.reject(
        Object.assign(new Error("Tracks: digital-literacy, research, information-evaluation."), {
          status: 404,
        }),
      ),
);
ep(registrySkl42Router, "get", "/lessons/:id/progress", ["STUDENT"], null, ({ actor, id }) =>
  track(id)
    ? track(id).progress(actor)
    : Promise.reject(Object.assign(new Error("Unknown track."), { status: 404 })),
);
ep(registrySkl42Router, "get", "/lesson/:id", ["STUDENT"], null, async ({ actor, id }) => {
  for (const t of Object.values(tracks)) {
    const r = await t.open(actor, id).catch(() => null);
    if (r) return r;
  }
  throw Object.assign(new Error("Lesson not found."), { status: 404 });
});
ep(
  registrySkl42Router,
  "post",
  "/lesson/:id/complete",
  ["STUDENT"],
  z.object({ answers: z.array(z.number().int()).max(20) }),
  async ({ actor, id, body }) => {
    for (const t of Object.values(tracks)) {
      const r = await t.complete(actor, id, body.answers).catch(() => null);
      if (r) return r;
    }
    throw Object.assign(new Error("Lesson not found."), { status: 404 });
  },
  200,
);
/* attempts, mastery, grading, reports */
ep(registrySkl42Router, "get", "/attempts/mine", ["STUDENT"], null, ({ actor }) =>
  attempts.history(actor),
);
ep(registrySkl42Router, "get", "/activities/:id/my-attempts", ["STUDENT"], null, ({ actor, id }) =>
  attempts.mine(actor, id),
);
ep(
  registrySkl42Router,
  "get",
  "/activities/:id/all-attempts",
  [...STAFF_ALL],
  null,
  ({ actor, id }) => attempts.forActivity(actor, id),
);
ep(registrySkl42Router, "get", "/mastery/mine", ["STUDENT"], null, ({ actor }) =>
  mastery.mine(actor),
);
ep(
  registrySkl42Router,
  "get",
  "/mastery/student/:id",
  [...STAFF_ALL, "COUNSELLOR"],
  null,
  ({ actor, id }) => mastery.forStudent(actor, id),
);
ep(registrySkl42Router, "get", "/mastery/cohort/:id", [...STAFF_ALL], null, ({ actor, id }) =>
  mastery.cohort(actor, id),
);
ep(
  registrySkl42Router,
  "post",
  "/attempts/:id/grade",
  AUTHOR,
  z.object({ score: z.number().min(0), feedback: z.string().max(1000).optional() }),
  ({ actor, id, body }) => grading.override(actor, id, body.score, body.feedback),
  200,
);
ep(registrySkl42Router, "get", "/activities/:id/grading-queue", AUTHOR, null, ({ actor, id }) =>
  grading.queue(actor, id),
);
ep(registrySkl42Router, "get", "/report", [...STAFF_ALL], null, async ({ actor, q, res }) => {
  if (q("format")) {
    await sendTable(res, await reporting.asTable(actor, { courseId: q("courseId") }), q("format"));
    return;
  }
  return reporting.report(actor, { courseId: q("courseId") });
});
