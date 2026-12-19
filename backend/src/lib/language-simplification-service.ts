// A46 AI020 — AI-powered language simplification: rewrites text at a target reading grade. The rule-based pass (plain-word swaps and shorter sentences) always works; when AI is available it is asked for a better rewrite, which is rejected if it changes numbers, drops names or loses length. The reading grade before and after is shown.
import * as K from "./a46-ai-kit.js";
import { simplifyByRules, simplifyPrompt, checkSimplified } from "./a46-ai-rules.js";

export async function simplify(
  actor: K.Actor,
  i: { text: string; targetGrade?: number; courseId?: string; useAi?: boolean },
  ask?: K.Ask,
) {
  const text = i.text.trim();
  if (text.length < 20) return K.fail(400, "Give at least a sentence to simplify.");
  if (text.length > 8000) return K.fail(413, "Simplify up to 8,000 characters at a time.");
  const grade = K.bounded(i.targetGrade, 8, 4, 12);
  const rules = simplifyByRules(text, grade <= 6 ? 14 : 20);
  const base = { method: "rules" as const, ...rules, targetGrade: grade, warnings: [] as string[] };
  if (!i.useAi) return base;
  try {
    if (i.courseId) await K.mustUseLearnerAi(actor, i.courseId);
    const p = simplifyPrompt(text, grade);
    const out = await K.callModel({
      actor,
      code: "AI020",
      feature: "practice-generator",
      courseId: i.courseId,
      system: p.system,
      prompt: p.prompt,
      maxTokens: 2000,
      contentType: "simplified_text",
      ask,
      cacheSafe: true,
    });
    const r = checkSimplified(text, out.text, grade);
    if (!r.ok)
      return {
        ...base,
        warnings: [
          `The AI rewrite was not used: ${r.problems.join(" ")} Showing the rule-based version.`,
        ],
      };
    if (r.value.gradeAfter > rules.gradeAfter)
      return {
        ...base,
        warnings: ["The rule-based version reads more easily than the AI rewrite, so it is shown."],
      };
    return {
      method: "ai" as const,
      ...r.value,
      targetGrade: grade,
      warnings: r.warnings,
      disclosure: out.disclosure,
    };
  } catch (e) {
    if ((e as { status?: number }).status === 403) throw e;
    return {
      ...base,
      warnings: [`AI was not available (${(e as Error).message}); showing the rule-based version.`],
    };
  }
}
