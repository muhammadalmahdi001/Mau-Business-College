// A46 AI030 — AI-assisted rubric drafting: criteria with performance levels drafted for a task; marks must add up to the assessment's total, every criterion needs a full-marks level and a descriptor for each level; an assessor approves before it becomes the assessment's rubric.
import * as K from "./a46-ai-kit.js";
import { rubricPrompt, parseRubric, type RubricCriterion } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: {
    assessmentId?: string;
    task: string;
    totalMarks?: number;
    criteria?: number;
    lessonIds?: string[];
  },
  ask?: K.Ask,
) {
  let total = i.totalMarks ?? 0;
  let task = i.task.trim();
  let title = "Rubric";
  if (i.assessmentId) {
    const a = await K.prisma.assessment.findUnique({
      where: { id: i.assessmentId },
      select: { courseId: true, title: true, totalMarks: true, instructions: true },
    });
    if (!a || a.courseId !== courseId) return K.fail(404, "Assessment not found in this course.");
    total = total || a.totalMarks;
    task = task || a.instructions || a.title;
    title = `Rubric: ${a.title}`;
  }
  if (task.length < 5) return K.fail(400, "Describe the task being marked.");
  if (!(total > 0)) return K.fail(400, "Say how many marks the task is worth.");
  const n = K.bounded(i.criteria, 4, 2, 8);
  return K.runGenerator<RubricCriterion[]>({
    actor,
    code: "AI030",
    courseId,
    kind: "assessment",
    contentType: "rubric",
    title,
    topic: task,
    lessonIds: i.lessonIds,
    ask,
    maxTokens: 2400,
    build: (g) => rubricPrompt(task, total, n, g.sources),
    parse: (t) => parseRubric(t, total),
    draftOf: (criteria) => ({ assessmentId: i.assessmentId ?? null, totalMarks: total, criteria }),
  });
}
