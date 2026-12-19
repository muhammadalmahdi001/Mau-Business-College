// A41 WEL010 — learning-barrier reporting. A learner reports something outside the course that blocks learning (connectivity, device, health, money, caring duties, transport, disability, language, safety). It is routed to the right team (ICT, counsellor, registrar, coordinator), confidential by default, hidden from course trainers when sensitive, and the learner is told when it is picked up and resolved.
import { prisma } from "./prisma.js";
import {
  BARRIERS,
  ROUTE_BARRIER,
  SENSITIVE_BARRIERS,
  barrierProblem,
  reportMoveProblem,
} from "./a41-wel-rules.js";
import * as conf from "./support-confidentiality-control-service.js";
import { activeUsersWithRole, audit, fail, mustBeStudent, notify, type Actor } from "./a41-kit.js";
const HANDLERS = [
  "COUNSELLOR",
  "ICT_ADMIN",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
  "PRINCIPAL",
];
export const kinds = () =>
  BARRIERS.map((b) => ({
    barrier: b,
    routedTo: ROUTE_BARRIER[b],
    private: SENSITIVE_BARRIERS.includes(b),
  }));
export async function report(actor: Actor, o: { barrier: string; description: string }) {
  const st = await mustBeStudent(actor),
    bad = barrierProblem(o);
  if (bad) return fail(400, bad);
  const row = await prisma.learningBarrierReport.create({
    data: {
      studentId: st.id,
      barrier: o.barrier,
      description: o.description.trim(),
      confidential: true,
    },
  });
  if (SENSITIVE_BARRIERS.includes(o.barrier))
    await prisma.supportConfidentiality.create({
      data: {
        subjectKind: "barrier",
        subjectId: row.id,
        level: o.barrier === "safety" || o.barrier === "health" ? "sensitive" : "restricted",
        reason: "Sensitive barrier type: restricted automatically",
        setById: actor.id,
      },
    });
  const team = ROUTE_BARRIER[o.barrier];
  for (const id of await activeUsersWithRole(team, 5))
    await notify(
      id,
      "A learner reported a barrier to learning",
      `A ${o.barrier} barrier was reported. Open the barrier queue to respond.`,
    );
  await audit(actor.id, "LEARNING_BARRIER_REPORTED", "LearningBarrierReport", row.id, {
    barrier: o.barrier,
    team,
  });
  return { ...row, routedTo: team };
}
export async function mine(actor: Actor) {
  const st = await mustBeStudent(actor);
  return prisma.learningBarrierReport.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      barrier: true,
      description: true,
      status: true,
      createdAt: true,
      resolvedAt: true,
    },
  });
}
export async function queue(actor: Actor, status = "open") {
  if (!HANDLERS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.learningBarrierReport.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const out = [];
  for (const r of rows) {
    const owner = await prisma.student.findUnique({
      where: { id: r.studentId },
      select: { userId: true, fullName: true },
    });
    const team = ROUTE_BARRIER[r.barrier];
    const mineByRoute =
      actor.role === team || ["SUPER_ADMIN", "PRINCIPAL", "COUNSELLOR"].includes(actor.role);
    if (!mineByRoute) continue;
    try {
      await conf.guard(
        actor,
        "barrier",
        r.id,
        owner?.userId ?? "",
        r.handledById ? [r.handledById] : [],
      );
      out.push({
        id: r.id,
        barrier: r.barrier,
        description: r.description,
        status: r.status,
        studentName: owner?.fullName ?? "Learner",
        createdAt: r.createdAt,
        routedTo: team,
      });
    } catch {
      out.push({
        id: r.id,
        barrier: r.barrier,
        description: "[Restricted]",
        status: r.status,
        studentName: "Restricted",
        createdAt: r.createdAt,
        routedTo: team,
      });
    }
  }
  return out;
}
export async function move(actor: Actor, id: string, to: string) {
  if (!HANDLERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.learningBarrierReport.findUnique({ where: { id } });
  if (!r) return fail(404, "Report not found.");
  if (
    ROUTE_BARRIER[r.barrier] !== actor.role &&
    !["SUPER_ADMIN", "PRINCIPAL", "COUNSELLOR"].includes(actor.role)
  )
    return fail(403, "This barrier is handled by another team.");
  const bad = reportMoveProblem(r.status, to, "handled by the support team");
  if (bad) return fail(409, bad);
  await prisma.learningBarrierReport.update({
    where: { id },
    data: {
      status: to,
      handledById: actor.id,
      ...(to === "resolved" ? { resolvedAt: new Date() } : {}),
    },
  });
  const owner = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (owner)
    await notify(
      owner.userId,
      to === "resolved" ? "Your barrier report was resolved" : "Your barrier report was picked up",
      "You can reply in your private support messages.",
    );
  await audit(actor.id, "LEARNING_BARRIER_" + to.toUpperCase(), "LearningBarrierReport", id, {});
  return { id, status: to };
}
