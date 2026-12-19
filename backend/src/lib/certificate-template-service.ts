// A32 CER005 — certificate templates: wording with placeholders, signatory, footer; one default; archived templates stay for old certificates.
import { prisma } from "./prisma.js";
import { DEFAULT_TEMPLATE_BODY, templateProblem } from "./certificate-ops-rules.js";
import { recordCertificateEvent } from "./certificate-event-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function createTemplate(
  input: {
    name: string;
    kind?: string;
    bodyText: string;
    footerText?: string | null;
    signatoryName?: string | null;
    signatoryTitle?: string | null;
    isDefault?: boolean;
  },
  actorId: string,
) {
  const bad = templateProblem(input);
  if (bad) fail(400, bad);
  if (
    await prisma.certificateTemplate.findFirst({
      where: { name: input.name.trim(), status: "active" },
      select: { id: true },
    })
  )
    fail(409, "A template with that name already exists.");
  const row = await prisma.certificateTemplate.create({
    data: {
      name: input.name.trim(),
      kind: input.kind ?? "course",
      bodyText: input.bodyText.trim(),
      footerText: input.footerText?.trim() || null,
      signatoryName: input.signatoryName?.trim() || null,
      signatoryTitle: input.signatoryTitle?.trim() || null,
      createdById: actorId,
    },
  });
  if (input.isDefault) await setDefault(row.id, actorId);
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_TEMPLATE_CREATED",
      entityType: "CertificateTemplate",
      entityId: row.id,
    },
  });
  return row;
}
export async function updateTemplate(
  id: string,
  input: {
    name?: string;
    bodyText?: string;
    footerText?: string | null;
    signatoryName?: string | null;
    signatoryTitle?: string | null;
  },
  actorId: string,
) {
  const t = await prisma.certificateTemplate.findUnique({ where: { id } });
  if (!t || t.status !== "active") return fail(404, "Template not found.");
  const bad = templateProblem({
    name: input.name ?? t.name,
    bodyText: input.bodyText ?? t.bodyText,
    kind: t.kind,
  });
  if (bad) fail(400, bad);
  const row = await prisma.certificateTemplate.update({
    where: { id },
    data: {
      ...(input.name ? { name: input.name.trim() } : {}),
      ...(input.bodyText ? { bodyText: input.bodyText.trim() } : {}),
      ...(input.footerText !== undefined ? { footerText: input.footerText?.trim() || null } : {}),
      ...(input.signatoryName !== undefined
        ? { signatoryName: input.signatoryName?.trim() || null }
        : {}),
      ...(input.signatoryTitle !== undefined
        ? { signatoryTitle: input.signatoryTitle?.trim() || null }
        : {}),
      updatedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_TEMPLATE_CHANGED",
      entityType: "CertificateTemplate",
      entityId: id,
    },
  });
  return row;
}
export async function setDefault(id: string, actorId: string) {
  const t = await prisma.certificateTemplate.findUnique({ where: { id } });
  if (!t || t.status !== "active") return fail(404, "Template not found.");
  await prisma.certificateTemplate.updateMany({
    where: { kind: t.kind, isDefault: true },
    data: { isDefault: false },
  });
  const row = await prisma.certificateTemplate.update({ where: { id }, data: { isDefault: true } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_TEMPLATE_DEFAULT_SET",
      entityType: "CertificateTemplate",
      entityId: id,
    },
  });
  return row;
}
export async function archiveTemplate(id: string, actorId: string) {
  const t = await prisma.certificateTemplate.findUnique({ where: { id } });
  if (!t || t.status !== "active") return fail(404, "Template not found.");
  if (t.isDefault) fail(409, "This is the default template. Choose another default first.");
  const row = await prisma.certificateTemplate.update({
    where: { id },
    data: { status: "archived" },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_TEMPLATE_ARCHIVED",
      entityType: "CertificateTemplate",
      entityId: id,
    },
  });
  return row;
}
export async function listTemplates(includeArchived = false) {
  return prisma.certificateTemplate.findMany({
    where: includeArchived ? {} : { status: "active" },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    take: 100,
  });
}
/** The template to use for a kind: the default, else the first active one, else built-in wording. */
export async function templateFor(kind = "course") {
  const t =
    (await prisma.certificateTemplate.findFirst({
      where: { kind, status: "active", isDefault: true },
    })) ??
    (await prisma.certificateTemplate.findFirst({
      where: { kind, status: "active" },
      orderBy: { createdAt: "asc" },
    }));
  return (
    t ?? {
      bodyText: DEFAULT_TEMPLATE_BODY,
      footerText: null,
      signatoryName: null,
      signatoryTitle: null,
    }
  );
}
export { recordCertificateEvent };
