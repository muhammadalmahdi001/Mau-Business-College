// A46 AI — mounted at /api/registry-ai46. AI002 AI008 AI009 AI011 AI012 AI013 AI016 AI018 AI019 AI020 AI021 AI022 AI023 AI024 AI026 AI027 AI029 AI030 AI033 AI034 AI036 AI037 AI038 AI039 AI040 AI041 AI042 AI043 AI044 AI045 AI088 AI089 AI095 AI096 AI097 AI098. Every generator makes a draft that a person approves (AI095 plans and content, AI096 assessment content) before learners or the question bank see it.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as adaptRec from "../lib/adaptive-learning-recommendations-service.js";
import * as captions from "../lib/ai-assisted-captions-service.js";
import * as lessonDraft from "../lib/ai-assisted-lesson-drafting-service.js";
import * as notes from "../lib/ai-assisted-note-generation-service.js";
import * as transcribe from "../lib/ai-assisted-transcription-service.js";
import * as translation from "../lib/ai-assisted-translation-service.js";
import * as fairness from "../lib/ai-fairness-evaluation-service.js";
import * as compare from "../lib/ai-generated-concept-comparisons-service.js";
import * as flashcards from "../lib/ai-generated-flashcards-service.js";
import * as glossary from "../lib/ai-generated-glossary-explanations-service.js";
import * as revision from "../lib/ai-generated-revision-summaries-service.js";
import * as worked from "../lib/ai-generated-worked-examples-service.js";
import * as csearch from "../lib/ai-powered-course-content-search-service.js";
import * as altExplain from "../lib/alternative-explanations-service.js";
import * as assessApproval from "../lib/assessment-content-approval-service.js";
import * as evidence from "../lib/competency-evidence-organization-service.js";
import * as a11yReview from "../lib/content-accessibility-review-service.js";
import * as quality from "../lib/content-quality-checks-service.js";
import * as tagging from "../lib/content-tagging-service.js";
import * as coverage from "../lib/curriculum-coverage-analysis-service.js";
import * as distractors from "../lib/distractor-generation-service.js";
import * as dupes from "../lib/duplicate-content-detection-service.js";
import * as blueprint from "../lib/examination-blueprinting-service.js";
import * as simplify from "../lib/language-simplification-service.js";
import * as analytics from "../lib/learning-analytics-explanations-service.js";
import * as outcomeMap from "../lib/learning-outcome-mapping-service.js";
import * as planApproval from "../lib/learning-plan-approval-service.js";
import * as resourceRec from "../lib/learning-resource-recommendations-service.js";
import * as multilingual from "../lib/multilingual-ai-support-service.js";
import * as qclass from "../lib/question-bank-classification-service.js";
import * as adaptQ from "../lib/question-difficulty-adaptation-service.js";
import * as metadata from "../lib/resource-metadata-extraction-service.js";
import * as rubric from "../lib/rubric-drafting-service.js";
import * as faq from "../lib/student-faq-search-service.js";
import * as progress from "../lib/student-progress-summaries-service.js";
import * as support from "../lib/student-support-responses-service.js";

export const registryAi46Router = Router();
const R = registryAi46Router;
const ANY = ALL_ROLES;
const STAFF = [
  "TRAINER",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
] as const;
const EXAM = [
  "TRAINER",
  "EXAMINATION_OFFICER",
  "SUPER_ADMIN",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
] as const;
const OVER = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
] as const;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const ids = z.array(z.string().max(40)).max(50).optional();
const decision = z.object({
  decision: z.enum(["approved", "rejected", "withdrawn"]),
  note: z.string().max(1000).optional(),
  draft: z.unknown().optional(),
});
const approvalQ = (q: (k: string) => string | undefined) => ({
  courseId: q("courseId"),
  status: q("status"),
});

/* AI008 flashcards */
ep(
  R,
  "post",
  "/courses/:id/flashcards",
  STAFF,
  z.object({
    count: z.number().int().optional(),
    topic: z.string().max(120).optional(),
    lessonIds: ids,
  }),
  ({ actor, id, body }) => flashcards.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/flashcards", ANY, null, ({ actor, id, q }) =>
  flashcards.deck(actor, id, {
    shuffle: q("shuffle") === "1",
    seed: num(q("seed")),
    topic: q("topic"),
  }),
);
ep(R, "get", "/flashcard-runs", OVER, null, ({ actor }) => flashcards.runs(actor));
/* AI009 revision summaries */
ep(
  R,
  "post",
  "/courses/:id/revision-summaries",
  STAFF,
  z.object({
    lessonIds: ids,
    topic: z.string().max(120).optional(),
    bullets: z.number().int().optional(),
  }),
  ({ actor, id, body }) => revision.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/revision-summaries", ANY, null, ({ actor, id }) =>
  revision.published(actor, id),
);
/* AI011 glossary */
ep(R, "get", "/courses/:id/glossary/suggest", STAFF, null, ({ actor, id, q }) =>
  glossary.suggestTerms(actor, id, num(q("max"))),
);
ep(
  R,
  "post",
  "/courses/:id/glossary",
  STAFF,
  z.object({ terms: z.array(z.string().max(80)).max(30).optional(), lessonIds: ids }),
  ({ actor, id, body }) => glossary.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/glossary", ANY, null, ({ actor, id, q }) =>
  glossary.lookup(actor, id, q("term")),
);
/* AI012 comparisons */
ep(
  R,
  "post",
  "/courses/:id/concept-comparisons",
  STAFF,
  z.object({ a: z.string().max(100), b: z.string().max(100), lessonIds: ids }),
  ({ actor, id, body }) => compare.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/concept-comparisons", ANY, null, ({ actor, id }) =>
  compare.published(actor, id),
);
/* AI013 worked examples */
ep(
  R,
  "post",
  "/courses/:id/worked-examples",
  STAFF,
  z.object({ topic: z.string().max(200), level: z.string().max(30).optional(), lessonIds: ids }),
  ({ actor, id, body }) => worked.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/worked-examples", ANY, null, ({ actor, id }) =>
  worked.published(actor, id),
);
/* AI024 notes */
ep(
  R,
  "post",
  "/courses/:id/study-notes",
  STAFF,
  z.object({ lessonIds: z.array(z.string().max(40)).min(1).max(30) }),
  ({ actor, id, body }) => notes.generate(actor, id, body),
);
ep(R, "get", "/courses/:id/study-notes", ANY, null, ({ actor, id }) => notes.published(actor, id));
/* AI026 lesson drafting */
ep(
  R,
  "post",
  "/courses/:id/lesson-drafts",
  STAFF,
  z.object({ topic: z.string().max(200), minutes: z.number().int().optional(), lessonIds: ids }),
  ({ actor, id, body }) => lessonDraft.generate(actor, id, body),
);
ep(
  R,
  "post",
  "/lesson-drafts/:id/create-lesson",
  STAFF,
  z.object({ moduleId: z.string().max(40) }),
  ({ actor, id, body }) => lessonDraft.createLesson(actor, id, body.moduleId),
);
/* AI021 translation */
ep(
  R,
  "post",
  "/courses/:id/translations",
  STAFF,
  z.object({
    lessonId: z.string().max(40).optional(),
    text: z.string().max(20_000).optional(),
    to: z.string().max(5),
    protect: z.array(z.string().max(60)).max(30).optional(),
  }),
  ({ actor, id, body }) => translation.translate(actor, id, body),
);
ep(R, "get", "/courses/:id/translations", ANY, null, ({ actor, id, q }) =>
  translation.forLesson(actor, id, q("lang") ?? "sw"),
);
/* AI020 simplification */
ep(
  R,
  "post",
  "/simplify",
  ANY,
  z.object({
    text: z.string().max(20_000),
    targetGrade: z.number().int().optional(),
    courseId: z.string().max(40).optional(),
    useAi: z.boolean().optional(),
  }),
  ({ actor, body }) => simplify.simplify(actor, body),
  200,
);
/* AI022 transcription (needs a speech provider) and AI023 captions */
ep(
  R,
  "post",
  "/courses/:id/transcripts",
  STAFF,
  z.object({
    mediaRef: z.string().max(200),
    audioUrl: z.string().max(500),
    lang: z.string().max(5).optional(),
  }),
  ({ actor, id, body }) => transcribe.transcribe(actor, id, body),
);
ep(
  R,
  "post",
  "/courses/:id/transcripts/import",
  STAFF,
  z.object({
    mediaRef: z.string().max(200),
    body: z.string().max(400_000),
    lang: z.string().max(5).optional(),
  }),
  ({ actor, id, body }) => transcribe.importTranscript(actor, id, body),
);
ep(R, "get", "/courses/:id/transcripts", STAFF, null, ({ actor, id }) =>
  transcribe.forCourse(actor, id),
);
ep(R, "get", "/transcripts/:id", STAFF, null, ({ actor, id }) => transcribe.get(actor, id));
ep(
  R,
  "put",
  "/transcripts/:id/review",
  STAFF,
  z.object({
    segments: z
      .array(z.object({ start: z.number(), end: z.number(), text: z.string().max(2000) }))
      .max(5000)
      .optional(),
    approve: z.boolean(),
  }),
  ({ actor, id, body }) => transcribe.review(actor, id, body),
);
ep(
  R,
  "post",
  "/transcripts/:id/captions",
  STAFF,
  z.object({ format: z.enum(["vtt", "srt"]).optional(), allowDraft: z.boolean().optional() }),
  ({ actor, id, body }) => captions.build(actor, id, body),
);
ep(R, "get", "/transcripts/:id/captions", STAFF, null, ({ actor, id }) =>
  captions.forTranscript(actor, id),
);
ep(
  R,
  "post",
  "/captions/:id/publish",
  STAFF,
  z.object({ lessonId: z.string().max(40) }),
  ({ actor, id, body }) => captions.publish(actor, id, body.lessonId),
);
/* AI016 adaptive recommendations and AI018 resource recommendations */
ep(
  R,
  "post",
  "/courses/:id/adaptive-recommendations/refresh",
  ANY,
  null,
  ({ actor, id }) => adaptRec.refresh(actor, id),
  200,
);
ep(R, "get", "/courses/:id/adaptive-recommendations", ANY, null, ({ actor, id }) =>
  adaptRec.list(actor, id),
);
ep(
  R,
  "put",
  "/adaptive-recommendations/:id",
  ANY,
  z.object({ action: z.enum(["accepted", "dismissed"]) }),
  ({ actor, id, body }) => adaptRec.respond(actor, id, body.action),
);
ep(R, "get", "/courses/:id/adaptive-recommendations/uptake", STAFF, null, ({ actor, id }) =>
  adaptRec.uptake(actor, id),
);
ep(
  R,
  "post",
  "/courses/:id/resource-recommendations",
  ANY,
  z.object({
    topics: z.array(z.string().max(80)).max(20).optional(),
    lang: z.string().max(5).optional(),
    max: z.number().int().optional(),
  }),
  ({ actor, id, body }) => resourceRec.recommend(actor, id, body),
  200,
);
ep(
  R,
  "put",
  "/resource-recommendations/:id",
  ANY,
  z.object({ action: z.enum(["accepted", "dismissed"]) }),
  ({ actor, id, body }) => resourceRec.respond(actor, id, body.action),
);
/* AI019 question difficulty adaptation */
ep(
  R,
  "post",
  "/courses/:id/adaptive-questions/answer",
  ["STUDENT"],
  z.object({ questionId: z.string().max(40), correct: z.boolean() }),
  ({ actor, id, body }) => adaptQ.answer(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/adaptive-questions/next", ["STUDENT"], null, ({ actor, id, q }) =>
  adaptQ.next(actor, id, { topic: q("topic"), exclude: q("exclude")?.split(",").filter(Boolean) }),
);
ep(R, "get", "/courses/:id/adaptive-questions/profile", ["STUDENT"], null, ({ actor, id }) =>
  adaptQ.profile(actor, id),
);
ep(R, "get", "/courses/:id/adaptive-questions/class", STAFF, null, ({ actor, id }) =>
  adaptQ.classView(actor, id),
);
/* AI002 course content search */
ep(R, "get", "/courses/:id/search", ANY, null, ({ actor, id, q }) =>
  csearch.search(actor, id, q("q") ?? "", { answer: q("answer") === "1", limit: num(q("limit")) }),
);
ep(
  R,
  "post",
  "/searches/:id/opened",
  ANY,
  z.object({ type: z.string().max(30), ref: z.string().max(60) }),
  ({ actor, id, body }) => csearch.opened(actor, id, body.type, body.ref),
  200,
);
ep(R, "get", "/courses/:id/search-gaps", STAFF, null, ({ actor, id, q }) =>
  csearch.gaps(actor, id, num(q("days"))),
);
/* AI089 alternative explanations */
ep(
  R,
  "post",
  "/courses/:id/alternative-explanations",
  ANY,
  z.object({ topic: z.string().max(200), preferStyle: z.string().max(40).optional() }),
  ({ actor, id, body }) => altExplain.another(actor, id, body),
);
ep(
  R,
  "put",
  "/alternative-explanations/:id/feedback",
  ANY,
  z.object({ helpful: z.boolean() }),
  ({ actor, id, body }) => altExplain.feedback(actor, id, body.helpful),
);
ep(R, "get", "/courses/:id/alternative-explanations/styles", STAFF, null, ({ actor, id }) =>
  altExplain.whichStylesHelp(actor, id),
);
/* AI095 approval of learning plans and study content */
ep(R, "get", "/plan-approvals", ANY, null, ({ actor, q }) =>
  planApproval.queue(actor, { ...approvalQ(q), mine: q("mine") === "1" }),
);
ep(R, "get", "/plan-approvals/mine", ANY, null, ({ actor }) => planApproval.mine(actor));
ep(R, "get", "/plan-approvals/stats", STAFF, null, ({ actor, q }) =>
  planApproval.stats(actor, q("courseId")),
);
ep(R, "get", "/plan-approvals/:id", ANY, null, ({ actor, id }) => planApproval.open(actor, id));
ep(R, "put", "/plan-approvals/:id", STAFF, decision, ({ actor, id, body }) =>
  planApproval.decide(actor, id, body),
);
/* AI096 approval of assessment content (four-eyes) */
ep(R, "get", "/assessment-approvals", EXAM, null, ({ actor, q }) =>
  assessApproval.queue(actor, approvalQ(q)),
);
ep(R, "get", "/assessment-approvals/:id", EXAM, null, ({ actor, id }) =>
  assessApproval.open(actor, id),
);
ep(R, "put", "/assessment-approvals/:id", EXAM, decision, ({ actor, id, body }) =>
  assessApproval.decide(actor, id, body),
);
/* AI027 outcome mapping, AI029 distractors, AI030 rubrics, AI043 classification, AI044 blueprint */
ep(
  R,
  "post",
  "/courses/:id/outcome-mapping",
  STAFF,
  z.object({
    lessonId: z.string().max(40).optional(),
    questionId: z.string().max(40).optional(),
    text: z.string().max(20_000).optional(),
    useAi: z.boolean().optional(),
  }),
  ({ actor, id, body }) => outcomeMap.suggest(actor, id, body),
  200,
);
ep(
  R,
  "post",
  "/courses/:id/outcome-mapping/accept",
  STAFF,
  z.object({ questionId: z.string().max(40), outcomeId: z.string().max(40) }),
  ({ actor, id, body }) => outcomeMap.accept(actor, id, body.questionId, body.outcomeId),
);
ep(R, "get", "/courses/:id/outcome-mapping/unmapped", STAFF, null, ({ actor, id }) =>
  outcomeMap.unmapped(actor, id),
);
ep(
  R,
  "post",
  "/courses/:id/distractors",
  EXAM,
  z.object({
    questionId: z.string().max(40).optional(),
    stem: z.string().max(2000).optional(),
    correct: z.string().max(500).optional(),
    count: z.number().int().optional(),
    lessonIds: ids,
  }),
  ({ actor, id, body }) => distractors.generate(actor, id, body),
);
ep(
  R,
  "post",
  "/courses/:id/rubric-drafts",
  EXAM,
  z.object({
    assessmentId: z.string().max(40).optional(),
    task: z.string().max(4000),
    totalMarks: z.number().int().optional(),
    criteria: z.number().int().optional(),
    lessonIds: ids,
  }),
  ({ actor, id, body }) => rubric.generate(actor, id, body),
);
ep(
  R,
  "post",
  "/courses/:id/question-classification",
  EXAM,
  z.object({ questionIds: ids, onlyUnclassified: z.boolean().optional() }),
  ({ actor, id, body }) => qclass.classify(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/question-classification/pending", EXAM, null, ({ actor, id }) =>
  qclass.pending(actor, id),
);
ep(
  R,
  "put",
  "/courses/:id/question-classification/:id2",
  EXAM,
  z.object({
    accept: z.boolean(),
    bloom: z.string().max(20).optional(),
    difficulty: z.string().max(20).optional(),
    topic: z.string().max(80).optional(),
  }),
  ({ actor, id, body, req }) => qclass.decide(actor, id, String(req.params.id2), body),
);
ep(
  R,
  "post",
  "/courses/:id/blueprints",
  EXAM,
  z.object({
    title: z.string().max(150).optional(),
    totalQuestions: z.number().int(),
    totalMarks: z.number().int(),
    bloomMix: z.record(z.number()).optional(),
    difficultyMix: z.record(z.number()).optional(),
    outcomeWeights: z.record(z.number()).optional(),
  }),
  ({ actor, id, body }) => blueprint.propose(actor, id, body),
  200,
);
/* AI033 competency evidence, AI034 progress summaries, AI045 analytics explanations */
ep(
  R,
  "post",
  "/students/:id/competencies/:id2/evidence-organisation",
  STAFF,
  null,
  ({ actor, id, req }) => evidence.organise(actor, id, String(req.params.id2)),
  200,
);
ep(
  R,
  "get",
  "/students/:id/competencies/:id2/evidence-organisation",
  STAFF,
  null,
  ({ actor, id, req }) => evidence.history(actor, id, String(req.params.id2)),
);
ep(R, "get", "/courses/:id/progress-facts/:id2", STAFF, null, ({ actor, id, req }) =>
  progress.facts(actor, id, String(req.params.id2)),
);
ep(
  R,
  "post",
  "/courses/:id/progress-summaries/:id2",
  STAFF,
  z.object({ useAi: z.boolean().optional() }),
  ({ actor, id, body, req }) => progress.summarise(actor, id, String(req.params.id2), body),
);
ep(
  R,
  "post",
  "/courses/:id/analytics-explanations/:id2",
  STAFF,
  z.object({ useAi: z.boolean().optional() }),
  ({ actor, id, body, req }) => analytics.explain(actor, id, String(req.params.id2), body),
  200,
);
/* AI036 coverage, AI037 metadata, AI038 tags, AI039 duplicates, AI040 accessibility review, AI041 quality */
ep(
  R,
  "post",
  "/courses/:id/coverage-analysis",
  STAFF,
  null,
  ({ actor, id }) => coverage.analyse(actor, id),
  200,
);
ep(R, "get", "/courses/:id/coverage-analysis", STAFF, null, ({ actor, id }) =>
  coverage.history(actor, id),
);
ep(
  R,
  "post",
  "/courses/:id/resource-metadata",
  STAFF,
  z.object({
    lessonId: z.string().max(40).optional(),
    text: z.string().max(50_000).optional(),
    title: z.string().max(200).optional(),
  }),
  ({ actor, id, body }) => metadata.extract(actor, id, body),
  200,
);
ep(
  R,
  "post",
  "/courses/:id/resource-metadata/confirm",
  STAFF,
  z.object({ lessonId: z.string().max(40), edits: z.record(z.unknown()).optional() }),
  ({ actor, id, body }) => metadata.confirm(actor, id, body.lessonId, (body.edits ?? {}) as never),
);
ep(R, "get", "/courses/:id/resource-metadata", ANY, null, ({ actor, id, q }) =>
  metadata.forCourse(actor, id, q("status")),
);
ep(
  R,
  "post",
  "/courses/:id/tag-suggestions",
  STAFF,
  z.object({ lessonId: z.string().max(40).optional(), questionId: z.string().max(40).optional() }),
  ({ actor, id, body }) => tagging.suggest(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/tag-suggestions", STAFF, null, ({ actor, id, q }) =>
  tagging.forCourse(actor, id, q("status")),
);
ep(
  R,
  "put",
  "/tag-suggestions/:id",
  STAFF,
  z.object({ decision: z.enum(["accepted", "rejected"]) }),
  ({ actor, id, body }) => tagging.decide(actor, id, body.decision),
);
ep(
  R,
  "post",
  "/courses/:id/duplicate-scan",
  STAFF,
  z.object({ near: z.number().optional(), includeQuestions: z.boolean().optional() }),
  ({ actor, id, body }) => dupes.scan(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/duplicates", STAFF, null, ({ actor, id, q }) =>
  dupes.open(actor, id, q("status")),
);
ep(
  R,
  "put",
  "/duplicates/:id",
  STAFF,
  z.object({ decision: z.enum(["confirmed", "dismissed"]), note: z.string().max(500).optional() }),
  ({ actor, id, body }) => dupes.decide(actor, id, body.decision, body.note),
);
ep(
  R,
  "post",
  "/courses/:id/accessibility-review/:id2",
  STAFF,
  null,
  ({ actor, id, req }) => a11yReview.review(actor, id, String(req.params.id2)),
  200,
);
ep(R, "get", "/courses/:id/accessibility-review", STAFF, null, ({ actor, id }) =>
  a11yReview.open(actor, id),
);
ep(R, "put", "/accessibility-review/:id/resolve", STAFF, null, ({ actor, id }) =>
  a11yReview.resolve(actor, id),
);
ep(
  R,
  "post",
  "/courses/:id/quality-checks",
  STAFF,
  z.object({ lessonIds: ids, questions: z.boolean().optional() }),
  ({ actor, id, body }) => quality.check(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/quality-checks", STAFF, null, ({ actor, id, q }) =>
  quality.open(actor, id, q("severity")),
);
/* AI042 support responses, AI097 FAQ search, AI098 multilingual */
ep(
  R,
  "post",
  "/support/ask",
  ANY,
  z.object({ question: z.string().max(2000), useAi: z.boolean().optional() }),
  ({ actor, body }) => support.ask(actor, body.question, { useAi: body.useAi }),
  200,
);
ep(
  R,
  "get",
  "/support/queue",
  ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  null,
  ({ actor }) => support.queue(actor),
);
ep(R, "put", "/support/:id/escalate", ANY, null, ({ actor, id }) => support.escalate(actor, id));
ep(
  R,
  "put",
  "/support/:id/close",
  ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  null,
  ({ actor, id }) => support.close(actor, id),
);
ep(R, "get", "/faq/search", ANY, null, ({ actor, q }) =>
  faq.search(actor, q("q") ?? "", { category: q("category"), limit: num(q("limit")) }),
);
ep(
  R,
  "put",
  "/faq/searches/:id/helpful",
  ANY,
  z.object({ yes: z.boolean() }),
  ({ actor, id, body }) => faq.helpful(actor, id, body.yes),
);
ep(R, "get", "/faq/gaps", OVER, null, ({ actor, q }) => faq.gaps(actor, num(q("days"))));
ep(R, "get", "/languages", ANY, null, async () => ({ languages: multilingual.supported() }));
ep(R, "get", "/language-preference", ANY, null, ({ actor }) => multilingual.preference(actor));
ep(
  R,
  "put",
  "/language-preference",
  ANY,
  z.object({ lang: z.string().max(5), secondary: z.string().max(5).nullable().optional() }),
  ({ actor, body }) => multilingual.setPreference(actor, body.lang, body.secondary),
);
ep(
  R,
  "post",
  "/localise",
  ANY,
  z.object({
    text: z.string().max(10_000),
    lang: z.string().max(5).optional(),
    question: z.string().max(1000).optional(),
    protect: z.array(z.string().max(60)).max(30).optional(),
  }),
  ({ actor, body }) => multilingual.localise(actor, body.text, body),
  200,
);
ep(R, "get", "/language-usage", OVER, null, ({ actor }) => multilingual.usage(actor));
/* AI088 fairness evaluation */
ep(
  R,
  "post",
  "/fairness-evaluations",
  OVER,
  z.object({
    courseId: z.string().max(40).optional(),
    groupBy: z.string().max(30),
    passMark: z.number().optional(),
  }),
  ({ actor, body }) => fairness.evaluate(actor, body),
  200,
);
ep(R, "get", "/fairness-evaluations", OVER, null, ({ actor }) => fairness.history(actor));
