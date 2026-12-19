// B2 HRM-004 — personnel files with confidentiality, expiry tracking and an access log.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, people, nameOf, staffDirectory, type Actor } from "./hr-common.js";
import {
  CONFIDENTIAL_BY_DEFAULT,
  documentProblem,
  expiringSoon,
  fileCompleteness,
} from "./hr-personnel-rules.js";

export { staffDirectory };

export async function fileOf(actor: Actor, userId: string) {
  const access = await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: userId });
  const docs = await prisma.hrPersonnelDocument.findMany({
    where: { userId, supersededAt: null },
    orderBy: { createdAt: "desc" },
  });
  const visible = access === "owner" ? docs.filter((d) => !d.confidential) : docs;
  const who = await people([userId, ...docs.map((d) => d.uploadedById)]);
  const profile = await prisma.staffProfile.findUnique({
    where: { userId },
    select: {
      staffNumber: true,
      department: true,
      title: true,
      hireDate: true,
      contractType: true,
    },
  });
  await prisma.hrFileAccessLog.create({
    data: { userId, actorId: actor.id, actorRole: actor.role, action: "view" },
  });
  const now = new Date();
  return {
    person: {
      id: userId,
      name: nameOf(who, userId),
      email: who.get(userId)?.email ?? "",
      role: who.get(userId)?.role ?? "",
      ...profile,
    },
    completeness: fileCompleteness(docs.map((d) => d.category)),
    expiring: expiringSoon(visible, now).map((d) => ({
      id: d.id,
      title: d.title,
      expiresAt: d.expiresAt,
    })),
    hiddenCount: docs.length - visible.length,
    documents: visible.map((d) => ({
      id: d.id,
      category: d.category,
      title: d.title,
      fileUrl: d.fileUrl,
      confidential: d.confidential,
      expiresAt: d.expiresAt,
      uploadedBy: nameOf(who, d.uploadedById),
      createdAt: d.createdAt,
    })),
  };
}

export async function addDocument(
  actor: Actor,
  userId: string,
  i: {
    category: string;
    title: string;
    fileUrl: string;
    confidential?: boolean;
    expiresAt?: string | null;
  },
) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: userId, write: true });
  const exp = i.expiresAt ? new Date(i.expiresAt) : null;
  const bad = documentProblem({
    category: i.category,
    title: i.title,
    fileUrl: i.fileUrl,
    expiresAt: exp,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    fail(404, "Staff member not found.");
  const d = await prisma.hrPersonnelDocument.create({
    data: {
      userId,
      category: i.category,
      title: i.title.trim(),
      fileUrl: i.fileUrl.trim(),
      confidential: i.confidential ?? CONFIDENTIAL_BY_DEFAULT.includes(i.category),
      expiresAt: exp,
      uploadedById: actor.id,
    },
  });
  await prisma.hrFileAccessLog.create({
    data: { userId, actorId: actor.id, actorRole: actor.role, action: "upload" },
  });
  await audit(actor, "PERSONNEL_DOC_ADD", "HrPersonnelDocument", d.id, {
    userId,
    category: i.category,
  });
  return d;
}

export async function supersede(actor: Actor, documentId: string) {
  const d = await prisma.hrPersonnelDocument.findUnique({ where: { id: documentId } });
  if (!d || d.supersededAt) fail(404, "Document not found.");
  await assertBusinessRecordAccess(actor, "hr_personnel", { subjectUserId: d.userId, write: true });
  await prisma.hrPersonnelDocument.update({
    where: { id: documentId },
    data: { supersededAt: new Date() },
  });
  await prisma.hrFileAccessLog.create({
    data: { userId: d.userId, actorId: actor.id, actorRole: actor.role, action: "supersede" },
  });
  await audit(actor, "PERSONNEL_DOC_SUPERSEDE", "HrPersonnelDocument", documentId, {
    userId: d.userId,
  });
  return { ok: true };
}

export async function accessLog(actor: Actor, userId: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const rows = await prisma.hrFileAccessLog.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.map((r) => r.actorId));
  return rows.map((r) => ({
    id: r.id,
    who: nameOf(who, r.actorId),
    role: r.actorRole,
    action: r.action,
    at: r.createdAt,
  }));
}

/** Staff-wide: files that are incomplete or hold documents about to expire. */
export async function fileHealth(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const staff = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "OBSERVER"] },
    },
    select: { id: true },
    take: 500,
  });
  const docs = await prisma.hrPersonnelDocument.findMany({
    where: { userId: { in: staff.map((s) => s.id) }, supersededAt: null },
    select: { userId: true, category: true, expiresAt: true, title: true },
  });
  const who = await people(staff.map((s) => s.id));
  const now = new Date();
  return staff
    .map((s) => {
      const mine = docs.filter((d) => d.userId === s.id);
      const c = fileCompleteness(mine.map((d) => d.category));
      return {
        userId: s.id,
        name: nameOf(who, s.id),
        percent: c.percent,
        missing: c.missing,
        expiring: expiringSoon(mine, now).length,
      };
    })
    .sort((a, b) => a.percent - b.percent);
}
