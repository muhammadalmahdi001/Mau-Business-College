// A39 BKP020 — business continuity documentation. Each document title keeps its versions; a new version starts as a draft, a second person approves it (superseding the previous), and diff() says how many lines changed. reviewsDue() lists approved documents older than a year.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { continuityProblem, lineDiff, nextVersion, reviewDue } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  READ = [...ADMINS, "AUDITOR", "QA_OFFICER"];
export async function newVersion(
  actor: { id: string; role: string },
  d: { title: string; body: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = continuityProblem(d);
  if (bad) return fail(400, bad);
  const vs = await prisma.continuityDocument.findMany({
    where: { title: d.title.trim() },
    select: { version: true },
  });
  const row = await prisma.continuityDocument.create({
    data: {
      title: d.title.trim(),
      version: nextVersion(vs.map((v) => v.version)),
      body: d.body,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "ContinuityDocument", row.id, {
    version: row.version,
  });
  return { id: row.id, title: row.title, version: row.version, status: row.status };
}
export async function approve(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    return fail(403, "The principal or a super administrator approves continuity documents.");
  const d = await prisma.continuityDocument.findUnique({ where: { id } });
  if (!d) return fail(404, "No such document.");
  if (d.status === "approved") return fail(409, "Already approved.");
  if (d.createdById === actor.id) return fail(403, "A second person must approve.");
  await prisma.continuityDocument.updateMany({
    where: { title: d.title, status: "approved" },
    data: { status: "superseded" },
  });
  const row = await prisma.continuityDocument.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id, approvedAt: now },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "ContinuityDocument", id, { approved: true });
  return { id, version: row.version, status: row.status };
}
export async function versions(actor: { role: string }, title: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.continuityDocument.findMany({
    where: { title },
    orderBy: { version: "desc" },
    select: { id: true, version: true, status: true, createdAt: true, approvedAt: true },
    take: 50,
  });
}
export async function current(actor: { role: string }, title: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return (
    (await prisma.continuityDocument.findFirst({
      where: { title, status: "approved" },
      orderBy: { version: "desc" },
    })) ?? fail(404, "No approved version of that document.")
  );
}
export async function diff(actor: { role: string }, aId: string, bId: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [a, b] = await Promise.all([
    prisma.continuityDocument.findUnique({ where: { id: aId } }),
    prisma.continuityDocument.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b) return fail(404, "Document not found.");
  if (a.title !== b.title) return fail(400, "Compare two versions of the same document.");
  return { from: a.version, to: b.version, ...lineDiff(a.body, b.body) };
}
export async function reviewsDue(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return (await prisma.continuityDocument.findMany({ where: { status: "approved" }, take: 200 }))
    .filter((d) => reviewDue(d.approvedAt, now))
    .map((d) => ({ id: d.id, title: d.title, version: d.version, approvedAt: d.approvedAt }));
}
