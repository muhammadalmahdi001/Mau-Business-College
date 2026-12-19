// A35 FDB014 — survey response export: CSV of answers with no identity columns (no user id, no name, no timestamps finer than a week), only once the minimum number of responses is reached, hidden comments left out, and every export written to the audit log.
import { prisma } from "./prisma.js";
import { questionsOf, surveyOf, responseCount, type Actor } from "./survey-core.js";
import { exportBlock, surveyCsv } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

export async function exportSurveyCsv(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  const n = await responseCount(surveyId);
  const block = exportBlock(n, s.minResponses, actor.role);
  if (block) fail(403, block);
  if (actor.role === "TRAINER" && s.createdById !== actor.id)
    fail(403, "Trainers can export only their own surveys.");
  const qs = await questionsOf(surveyId);
  const [responses, answers] = await Promise.all([
    prisma.surveyResponse.findMany({
      where: { surveyId },
      select: { id: true, submittedAt: true },
      orderBy: { id: "asc" },
      take: 20_000,
    }),
    prisma.surveyAnswer.findMany({
      where: { surveyId },
      select: {
        responseId: true,
        questionId: true,
        valueNum: true,
        valueText: true,
        valueJson: true,
        hidden: true,
      },
      take: 400_000,
    }),
  ]);
  const by = new Map<string, Record<string, unknown>>();
  for (const a of answers) {
    const m = by.get(a.responseId) ?? {};
    m[a.questionId] = a.hidden
      ? "[hidden by moderator]"
      : (a.valueNum ??
        a.valueText ??
        (Array.isArray(a.valueJson) ? (a.valueJson as string[]).join("; ") : ""));
    by.set(a.responseId, m);
  }
  // Rows are shuffled (cuids sort by creation time), so the file's order cannot be matched to a login log either.
  const mix = (id: string) => {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  const rows = [...responses]
    .sort((a, b) => mix(a.id) - mix(b.id))
    .map((r, i) => ({ n: i + 1, at: r.submittedAt, answers: by.get(r.id) ?? {} }));
  const csv = surveyCsv(qs, rows, { includeDate: !s.anonymous || n >= s.minResponses * 3 });
  await audit(actor.id, "SURVEY_EXPORTED", "Survey", s.id, {
    rows: rows.length,
    anonymous: s.anonymous,
  });
  return { filename: `survey-${s.id.slice(0, 8)}.csv`, csv, rows: rows.length };
}
