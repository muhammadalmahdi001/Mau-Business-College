// A39 BKP010 — disaster recovery procedures. One versioned procedure per failure scenario (database loss, file loss, ransomware, hosting outage, credential compromise): ordered steps, each with an owner and a time limit. A second person approves; coverage() lists scenarios with no approved procedure. The overall recovery plan itself stays in disaster-recovery-service.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  DR_SCENARIOS,
  missingScenarios,
  procedureMinutes,
  procedureProblem,
} from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
type P = {
  scenario: string;
  title: string;
  steps: { instruction: string; owner: string; maxMinutes: number }[];
};
export async function save(actor: { id: string; role: string }, p: P) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = procedureProblem(p);
  if (bad) return fail(400, bad);
  const last = await prisma.drProcedure.findFirst({
    where: { scenario: p.scenario },
    orderBy: { version: "desc" },
  });
  const row = await prisma.drProcedure.create({
    data: {
      scenario: p.scenario,
      title: p.title.trim(),
      version: (last?.version ?? 0) + 1,
      steps: p.steps as never,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "DrProcedure", row.id, {
    scenario: p.scenario,
    version: row.version,
  });
  return { ...row, totalMinutes: procedureMinutes(p.steps) };
}
export async function approve(actor: { id: string; role: string }, id: string) {
  if (!["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    return fail(403, "The principal or a super administrator approves procedures.");
  const p = await prisma.drProcedure.findUnique({ where: { id } });
  if (!p) return fail(404, "No such procedure.");
  if (p.status === "approved") return fail(409, "Already approved.");
  if (p.createdById === actor.id) return fail(403, "A second person must approve.");
  await prisma.drProcedure.updateMany({
    where: { scenario: p.scenario, status: "approved" },
    data: { status: "superseded" },
  });
  const row = await prisma.drProcedure.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "DrProcedure", id, { approved: true });
  return row;
}
export async function current(actor: { role: string }, scenario: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const p = await prisma.drProcedure.findFirst({
    where: { scenario, status: "approved" },
    orderBy: { version: "desc" },
  });
  return p
    ? { ...p, totalMinutes: procedureMinutes(p.steps as { maxMinutes: number }[]) }
    : fail(404, "No approved procedure for that scenario.");
}
export async function coverage(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.drProcedure.findMany({
    where: { status: "approved" },
    select: { scenario: true, version: true, title: true },
  });
  return {
    scenarios: DR_SCENARIOS,
    covered: rows,
    missing: missingScenarios(rows.map((r) => r.scenario)),
  };
}
export const missing = async () =>
  missingScenarios(
    (
      await prisma.drProcedure.findMany({
        where: { status: "approved" },
        select: { scenario: true },
      })
    ).map((r) => r.scenario),
  );
