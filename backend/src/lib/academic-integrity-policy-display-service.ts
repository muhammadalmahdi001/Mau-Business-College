// A45 INT001 — academic-integrity policy display: learners and staff open the current academic policies with their version and effective date; each opening is recorded so the registry can show who has seen which version.
import { prisma } from "./prisma.js";
import { fail, bounded, mustViewInt, type Actor } from "./a45-int-kit.js";

export async function list() {
  return prisma.policyDocument.findMany({
    where: { category: "academic" },
    orderBy: { title: "asc" },
    select: { id: true, title: true, version: true, effectiveDate: true, documentUrl: true },
    take: 100,
  });
}
export async function open(actor: Actor, policyId: string) {
  const p = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!p || p.category !== "academic") return fail(404, "Policy not found.");
  await prisma.a45IntPolicyView.create({
    data: { userId: actor.id, policyId, version: p.version },
  });
  return p;
}
export async function myViews(actor: Actor) {
  return prisma.a45IntPolicyView.findMany({
    where: { userId: actor.id },
    orderBy: { viewedAt: "desc" },
    take: 100,
  });
}
export async function coverage(actor: Actor, policyId: string) {
  mustViewInt(actor);
  const p = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!p) return fail(404, "Policy not found.");
  const viewers = await prisma.a45IntPolicyView.findMany({
    where: { policyId, version: p.version },
    distinct: ["userId"],
    select: { userId: true },
    take: 50_000,
  });
  const students = await prisma.student.count();
  return { policyId, version: p.version, uniqueViewers: viewers.length, students };
}
export async function recentViews(actor: Actor, limit = 50) {
  mustViewInt(actor);
  return prisma.a45IntPolicyView.findMany({
    orderBy: { viewedAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
