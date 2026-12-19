// A38 CMP031 — configurable competency grading scales. A scale maps a 0-100 score to the three stored levels (developing, competent, advanced) with its own thresholds and learner-facing labels. One scale
// is the default; recording a competency with level "auto" and a score picks the level from it (hook in curriculum-coverage-db). Thresholds must start at 0 and increase; changing one is audited.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateTag } from "./response-cache-service.js";
import { DEFAULT_SCALE, scaleProblem, scoreToLevel, type ScaleLevel } from "./a38-cmp-rules.js";
const CURR = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"];
const defaultScale = () =>
  cached(
    "cmp-scale",
    20_000,
    async () => {
      const s = await prisma.competencyScale.findFirst({
        where: { isDefault: true, active: true },
      });
      return (s?.levels as ScaleLevel[] | undefined) ?? DEFAULT_SCALE;
    },
    ["cmp-scale"],
  );
export async function levelFor(score: number, scaleCode?: string) {
  if (!Number.isFinite(score) || score < 0 || score > 100) return fail(400, "Score is 0 to 100.");
  const levels = scaleCode
    ? (((await prisma.competencyScale.findUnique({ where: { code: scaleCode } }))?.levels as
        | ScaleLevel[]
        | undefined) ?? (await defaultScale()))
    : await defaultScale();
  return scoreToLevel(levels, score);
}
export async function save(
  actor: { id: string; role: string },
  s: { code: string; name: string; levels: ScaleLevel[]; isDefault?: boolean; active?: boolean },
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  if (!/^[A-Z][A-Z0-9_-]{1,20}$/.test(s.code))
    return fail(400, "Scale codes are capitals, e.g. CBET-STD.");
  if (s.name.trim().length < 3) return fail(400, "Name the scale.");
  const bad = scaleProblem(s.levels);
  if (bad) return fail(400, bad);
  if (s.isDefault && s.active === false) return fail(400, "The default scale must be active.");
  if (s.isDefault)
    await prisma.competencyScale.updateMany({
      where: { isDefault: true },
      data: { isDefault: false },
    });
  const data = {
    name: s.name.trim(),
    levels: s.levels as never,
    isDefault: !!s.isDefault,
    active: s.active ?? true,
  };
  const row = await prisma.competencyScale.upsert({
    where: { code: s.code },
    create: { code: s.code, ...data, createdById: actor.id },
    update: data,
  });
  invalidateTag("cmp-scale");
  await audit(actor.id, "COMPETENCY_SCALE_SAVED", "CompetencyScale", row.id, {
    code: s.code,
    levels: s.levels,
  });
  return row;
}
export const list = async () => {
  const rows = await prisma.competencyScale.findMany({ orderBy: { code: "asc" }, take: 50 });
  return { builtIn: DEFAULT_SCALE, scales: rows };
};
export async function preview(levels: ScaleLevel[]) {
  const bad = scaleProblem(levels);
  if (bad) return fail(400, bad);
  return [0, 25, 40, 49, 50, 65, 79, 80, 100].map((s) => ({
    score: s,
    level: scoreToLevel(levels, s),
  }));
}
export async function labels(userId?: string) {
  void userId;
  const levels = await defaultScale();
  return Object.fromEntries(levels.map((l) => [l.key, l.label]));
}
