// A44 EXTN013 — configurable grading scales: administrators define bands (A–E, distinction/pass/fail, or any scheme) and a pass mark; the bands are checked for gaps and overlaps, one scale is the default, and any score can be converted to a grade.
import { prisma } from "./prisma.js";
import { scaleProblems, gradeFor, DEFAULT_BANDS, type Band } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeRole, asArray, type Actor } from "./a44-kit.js";

const WRITE = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"] as const;
export async function define(
  actor: Actor,
  name: string,
  bands: Band[],
  passMark: number,
  makeDefault = false,
) {
  mustBeRole(actor, WRITE, "Only academic administrators change grading scales.");
  if (name.trim().length < 2) fail(400, "Name the scale.");
  const p = scaleProblems(bands, passMark);
  if (p.length) fail(400, p[0]);
  if (await prisma.a44GradingScale.findUnique({ where: { name: name.trim() } }))
    fail(409, "A scale with that name exists.");
  if (makeDefault)
    await prisma.a44GradingScale.updateMany({
      where: { isDefault: true },
      data: { isDefault: false },
    });
  const s = await prisma.a44GradingScale.create({
    data: {
      name: name.trim(),
      bands: j(bands),
      passMark,
      isDefault: makeDefault,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "extn.grading_scale.define", "A44GradingScale", s.id, { name });
  return s;
}
export async function setDefault(actor: Actor, name: string) {
  mustBeRole(actor, WRITE, "Not allowed.");
  const s = await prisma.a44GradingScale.findUnique({ where: { name } });
  if (!s) return fail(404, "Scale not found.");
  await prisma.a44GradingScale.updateMany({
    where: { isDefault: true },
    data: { isDefault: false },
  });
  await prisma.a44GradingScale.update({ where: { name }, data: { isDefault: true } });
  await audit(actor.id, "extn.grading_scale.default", "A44GradingScale", s.id, {});
  return { name, isDefault: true };
}
export async function list() {
  const rows = await prisma.a44GradingScale.findMany({ orderBy: { name: "asc" }, take: 50 });
  return rows.length
    ? rows
    : [
        {
          id: "built-in",
          name: "Built-in A–E",
          bands: DEFAULT_BANDS,
          passMark: 50,
          isDefault: true,
        },
      ];
}
export async function convert(score: number, scaleName?: string) {
  if (!(score >= 0 && score <= 100)) fail(400, "Score must be 0 to 100.");
  const s = scaleName
    ? await prisma.a44GradingScale.findUnique({ where: { name: scaleName } })
    : ((await prisma.a44GradingScale.findFirst({ where: { isDefault: true } })) ?? null);
  const bands = s ? asArray<Band>(s.bands) : DEFAULT_BANDS;
  const pass = s?.passMark ?? 50;
  const g = gradeFor(bands, score, pass);
  return {
    score,
    scale: s?.name ?? "Built-in A–E",
    ...(g ?? { grade: null, points: null, remark: null, passed: score >= pass }),
  };
}
export async function remove(actor: Actor, name: string) {
  mustBeRole(actor, WRITE, "Not allowed.");
  const s = await prisma.a44GradingScale.findUnique({ where: { name } });
  if (!s) return fail(404, "Scale not found.");
  if (s.isDefault) fail(409, "Choose another default scale first.");
  await prisma.a44GradingScale.delete({ where: { name } });
  await audit(actor.id, "extn.grading_scale.remove", "A44GradingScale", s.id, {});
  return { removed: true };
}
