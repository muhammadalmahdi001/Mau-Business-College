// A46 INTG032 — QTI 2.1 and 3.0 import and export: a zip of QTI items (choice, text-entry and extended-text) is read, each item checked and added to a unit's question bank (duplicates and invalid items are listed, not guessed at); a unit's approved questions are exported as a QTI package of either version. Packages are size-limited and unsafe paths are refused. Each run is recorded.
import { prisma } from "./prisma.js";
import { fail, audit, mustTeachCourse, mustBeRole, j, type Actor } from "./a44-kit.js";
import { createBankQuestion } from "./question-bank-service.js";
import { readQtiPackage, buildQtiPackage, type QtiQuestion } from "./a46-intg-rules.js";

const unitOf = async (courseId: string) =>
  (await prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } }))?.unitId ??
  fail(404, "Course not found.");
export async function importPackage(
  actor: Actor,
  courseId: string,
  zip: Buffer,
  opts: { dryRun?: boolean } = {},
) {
  await mustTeachCourse(actor, courseId);
  if (zip.length > 20 * 1024 * 1024) return fail(413, "The package is over 20 MB.");
  const unitId = await unitOf(courseId);
  const r = readQtiPackage(zip);
  const problems = [...r.problems];
  let added = 0,
    duplicates = 0;
  for (const q of r.questions) {
    if (opts.dryRun) continue;
    try {
      await createBankQuestion(actor, {
        unitId,
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: q.correct ?? undefined,
        marks: Math.max(1, Math.round(q.marks)),
        difficulty: "medium",
        topic: undefined,
        explanation: undefined,
      });
      added++;
    } catch (e) {
      const m = (e as Error).message;
      if (/duplicate|already/i.test(m)) duplicates++;
      else problems.push(`"${q.title}": ${m}`.slice(0, 200));
    }
  }
  const job = await prisma.a46PackageJob.create({
    data: {
      kind: "qti",
      direction: "import",
      unitId,
      courseId,
      userId: actor.id,
      status: problems.length && !added && !opts.dryRun ? "failed" : "done",
      counts: j({
        found: r.questions.length,
        added,
        duplicates,
        version: r.version,
        dryRun: !!opts.dryRun,
      }),
      problems: j(problems.slice(0, 100)),
    },
  });
  await audit(actor.id, "qti.import", "A46PackageJob", job.id, { added });
  return {
    jobId: job.id,
    version: r.version,
    found: r.questions.length,
    added: opts.dryRun ? 0 : added,
    duplicates,
    problems: problems.slice(0, 100),
    dryRun: !!opts.dryRun,
  };
}
export async function exportPackage(
  actor: Actor,
  courseId: string,
  i: { version?: "2.1" | "3.0"; questionIds?: string[] } = {},
) {
  await mustTeachCourse(actor, courseId);
  const unitId = await unitOf(courseId);
  const version = i.version === "3.0" ? "3.0" : "2.1";
  const rows = await prisma.question.findMany({
    where: {
      unitId,
      archivedAt: null,
      approvedById: { not: null },
      type: { in: ["mcq", "short_answer", "essay"] },
      ...(i.questionIds?.length ? { id: { in: i.questionIds } } : {}),
    },
    select: {
      id: true,
      type: true,
      prompt: true,
      options: true,
      correctAnswer: true,
      marks: true,
      topic: true,
    },
    take: 2000,
  });
  if (!rows.length) return fail(404, "There are no approved questions to export.");
  const qs: QtiQuestion[] = rows.map((r) => ({
    id: `q${r.id}`,
    title: (r.topic ?? r.prompt).slice(0, 60),
    type: r.type as QtiQuestion["type"],
    prompt: r.prompt,
    options: r.options,
    correct: r.correctAnswer,
    marks: r.marks,
  }));
  const buf = buildQtiPackage(qs, version);
  const job = await prisma.a46PackageJob.create({
    data: {
      kind: "qti",
      direction: "export",
      unitId,
      courseId,
      userId: actor.id,
      counts: j({ questions: qs.length, version, bytes: buf.length }),
      problems: j([]),
    },
  });
  return {
    jobId: job.id,
    version,
    questions: qs.length,
    filename: `qti-${version}-${job.id.slice(-6)}.zip`,
    base64: buf.toString("base64"),
  };
}
export async function jobs(actor: Actor) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "ICT_ADMIN", "TRAINER", "EXAMINATION_OFFICER", "QA_OFFICER"],
    "Not for your role.",
  );
  return prisma.a46PackageJob.findMany({
    where: { kind: "qti", ...(actor.role === "TRAINER" ? { userId: actor.id } : {}) },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
