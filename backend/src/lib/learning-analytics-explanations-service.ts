// A46 AI045 — AI-assisted learning-analytics explanations: turns a course's numbers (scores, attendance, submissions over time) into plain-language sentences with the trend, the cohort comparison and unusual values. The sentences come from the numbers by rule, so they are always true to the data; AI may reword them but is rejected if it adds a figure.
import * as K from "./a46-ai-kit.js";
import { explainMetric, checkNarrative, type MetricPoint } from "./a46-ai2-rules.js";

async function series(
  courseId: string,
  metric: string,
): Promise<{ points: MetricPoint[]; unit: string; hi: boolean }> {
  if (metric === "score") {
    const rows = await K.prisma.submission.findMany({
      where: { assessment: { courseId }, score: { not: null } },
      select: {
        score: true,
        submittedAt: true,
        assessment: { select: { totalMarks: true, title: true } },
      },
      orderBy: { submittedAt: "asc" },
      take: 500,
    });
    const by = new Map<string, number[]>();
    for (const r of rows) {
      if (!r.assessment?.totalMarks) continue;
      const k = r.assessment.title;
      by.set(k, [...(by.get(k) ?? []), (r.score! / r.assessment.totalMarks) * 100]);
    }
    return {
      points: [...by.entries()].map(([label, v]) => ({
        label,
        value: v.reduce((s, x) => s + x, 0) / v.length,
      })),
      unit: "%",
      hi: true,
    };
  }
  if (metric === "submissions") {
    const rows = await K.prisma.submission.findMany({
      where: { assessment: { courseId } },
      select: { submittedAt: true },
      take: 5000,
    });
    const by = new Map<string, number>();
    for (const r of rows) {
      const d = r.submittedAt;
      const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      by.set(k, (by.get(k) ?? 0) + 1);
    }
    return {
      points: [...by.entries()].sort().map(([label, value]) => ({ label, value })),
      unit: "",
      hi: true,
    };
  }
  return K.fail(400, "Metric must be score or submissions.");
}
export async function explain(
  actor: K.Actor,
  courseId: string,
  metric: string,
  i: { useAi?: boolean } = {},
  ask?: K.Ask,
) {
  await K.mustTeachCourse(actor, courseId);
  const s = await series(courseId, metric);
  const cohort = s.points.length
    ? s.points.reduce((a, p) => a + p.value, 0) / s.points.length
    : null;
  const e = explainMetric({
    name: metric === "score" ? "average score" : "submissions",
    unit: s.unit,
    series: s.points,
    cohortAvg: cohort,
    higherIsBetter: s.hi,
  });
  let text = e.sentences.join(" ");
  let method: "rules" | "ai" = "rules";
  let disclosure: string | null = null;
  if (i.useAi && s.points.length) {
    try {
      const out = await K.callModel({
        actor,
        code: "AI045",
        feature: "qa-assistant",
        courseId,
        system:
          "Rewrite these findings for a busy trainer in 3 or 4 plain sentences. Use only the numbers given; add no new numbers or causes.",
        prompt: e.facts.concat(e.sentences).join("\n"),
        maxTokens: 400,
        contentType: "analytics_explanation",
        ask,
      });
      const chk = checkNarrative(out.text, e.facts.concat(e.sentences));
      if (chk.ok) {
        text = out.text.trim();
        method = "ai";
        disclosure = out.disclosure;
      }
    } catch {
      /* keep the rule-based text */
    }
  }
  return {
    metric,
    points: s.points,
    text,
    method,
    trend: e.trend,
    outliers: e.outliers,
    disclosure,
  };
}
