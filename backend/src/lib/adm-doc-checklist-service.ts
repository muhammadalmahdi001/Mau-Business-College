// B3 ADS-003 / APP-003 — per-programme document checklists (staff) and the applicant's own requirement list with status.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { audit, fail, ownedApplication, staffNames, type Actor } from "./adm-common.js";
import {
  applicableItems,
  checklistProblem,
  defaultChecklist,
  diffChecklist,
  toRequired,
  uploadProblem,
  type ChecklistItem,
} from "./adm-doc-checklist-rules.js";
import { countByStatus, documentStatus } from "./applicant-document-rules.js";

type Row = Awaited<ReturnType<typeof prisma.admProgrammeDocRequirement.findMany>>[number];
const formats = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const toItem = (r: Row): ChecklistItem => ({
  category: r.category,
  label: r.label,
  hint: r.hint,
  mandatory: r.mandatory,
  appliesWhen: r.appliesWhen === "prior_learning" ? "prior_learning" : "always",
  acceptedFormats: formats(r.acceptedFormats),
  maxSizeMb: r.maxSizeMb,
  sortOrder: r.sortOrder,
});

export async function checklistFor(
  programmeId: string,
): Promise<{ configured: boolean; items: ChecklistItem[] }> {
  const rows = await prisma.admProgrammeDocRequirement.findMany({
    where: { programmeId, active: true },
    orderBy: { sortOrder: "asc" },
  });
  return rows.length
    ? { configured: true, items: rows.map(toItem) }
    : { configured: false, items: defaultChecklist() };
}

export async function programmeChoices() {
  const programmes = await prisma.programme.findMany({
    where: { approvalStatus: { not: "withdrawn" } },
    select: { id: true, name: true, qualificationLevel: true },
    orderBy: { name: "asc" },
  });
  const counts = await prisma.admProgrammeDocRequirement.groupBy({
    by: ["programmeId"],
    where: { active: true },
    _count: { _all: true },
  });
  return programmes.map((p) => ({
    id: p.id,
    name: p.name,
    level: p.qualificationLevel,
    configured: counts.some((c) => c.programmeId === p.id),
    documents: counts.find((c) => c.programmeId === p.id)?._count._all ?? 0,
  }));
}

export async function saveChecklist(actor: Actor, programmeId: string, items: ChecklistItem[]) {
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true, name: true },
  });
  if (!programme) fail(404, "Programme not found.");
  const clean = items.map((i, n) => ({
    ...i,
    label: i.label.trim(),
    hint: i.hint.trim(),
    sortOrder: n,
  }));
  const bad = checklistProblem(clean);
  if (bad) fail(400, bad);
  const before = (await checklistFor(programmeId)).items;
  const changes = diffChecklist(before, clean);
  if (changes.length === 0) fail(409, "Nothing changed.");
  await prisma.$transaction(async (tx) => {
    await tx.admProgrammeDocRequirement.updateMany({
      where: { programmeId, active: true, category: { notIn: clean.map((c) => c.category) } },
      data: { active: false, updatedById: actor.id },
    });
    for (const it of clean) {
      const data = {
        label: it.label,
        hint: it.hint,
        mandatory: it.mandatory,
        appliesWhen: it.appliesWhen,
        acceptedFormats: it.acceptedFormats as Prisma.InputJsonValue,
        maxSizeMb: it.maxSizeMb,
        sortOrder: it.sortOrder,
        active: true,
        updatedById: actor.id,
      };
      await tx.admProgrammeDocRequirement.upsert({
        where: { programmeId_category: { programmeId, category: it.category } },
        update: data,
        create: { programmeId, category: it.category, ...data },
      });
    }
    await tx.admChecklistChange.create({
      data: {
        programmeId,
        summary: changes
          .map((c) => `${c.label}: ${c.kind}`)
          .slice(0, 6)
          .join("; "),
        changes: changes as unknown as Prisma.InputJsonValue,
        changedById: actor.id,
      },
    });
  });
  await audit(actor, "CHECKLIST_SAVED", programmeId, {
    programme: programme.name,
    changes: changes.length,
  });
  return { programmeId, changes };
}

export async function copyChecklist(actor: Actor, fromProgrammeId: string, toProgrammeId: string) {
  if (fromProgrammeId === toProgrammeId) fail(400, "Choose a different programme to copy from.");
  const from = await checklistFor(fromProgrammeId);
  if (!from.configured)
    fail(409, "That programme uses the standard checklist; there is nothing to copy.");
  return saveChecklist(actor, toProgrammeId, from.items);
}

export async function checklistHistory(programmeId: string) {
  const rows = await prisma.admChecklistChange.findMany({
    where: { programmeId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const names = await staffNames(rows.map((r) => r.changedById));
  return rows.map((r) => ({
    id: r.id,
    summary: r.summary,
    changes: r.changes,
    by: names.get(r.changedById) ?? "Unknown user",
    at: r.createdAt.toISOString(),
  }));
}

export async function checkUpload(
  programmeId: string,
  category: string,
  fileName: string,
  sizeBytes: number,
) {
  const { items } = await checklistFor(programmeId);
  const problem = uploadProblem(
    items.find((i) => i.category === category),
    fileName,
    sizeBytes,
  );
  return { ok: problem === null, problem };
}

/** What this applicant must send for this application, and where each document stands. */
export async function myRequirements(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const { configured, items } = await checklistFor(app.programmeId);
  const applicable = applicableItems(items, app.priorLearningClaim);
  const [docs, reviews] = await Promise.all([
    prisma.document.findMany({
      where: { applicationId },
      select: { id: true, category: true, uploadedAt: true, verified: true, originalName: true },
    }),
    prisma.admDocumentReview.findMany({ where: { applicationId } }),
  ]);
  const status = documentStatus(toRequired(applicable), docs, reviews);
  const rows = status.map((s) => {
    const it = applicable.find((i) => i.category === s.category)!;
    return {
      ...s,
      mandatory: it.mandatory,
      acceptedFormats: it.acceptedFormats,
      maxSizeMb: it.maxSizeMb,
    };
  });
  const outstanding = rows.filter(
    (r) => r.mandatory && (r.status === "missing" || r.status === "needs_replacement"),
  );
  return {
    refNumber: app.refNumber,
    programme: app.programme.name,
    standard: !configured,
    rows,
    counts: countByStatus(rows),
    outstanding: outstanding.map((o) => o.label),
    readyToReview: outstanding.length === 0,
  };
}

/** Staff view of the same list for one application. */
export async function staffRequirements(applicationId: string) {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { programme: { select: { name: true } } },
  });
  if (!app) fail(404, "Application not found.");
  const { items } = await checklistFor(app.programmeId);
  const applicable = applicableItems(items, app.priorLearningClaim);
  const [docs, reviews] = await Promise.all([
    prisma.document.findMany({
      where: { applicationId },
      select: { id: true, category: true, uploadedAt: true, verified: true, originalName: true },
    }),
    prisma.admDocumentReview.findMany({ where: { applicationId } }),
  ]);
  const rows = documentStatus(toRequired(applicable), docs, reviews).map((s) => ({
    ...s,
    mandatory: applicable.find((i) => i.category === s.category)?.mandatory ?? true,
  }));
  return {
    refNumber: app.refNumber,
    applicant: app.fullName,
    programme: app.programme.name,
    rows,
    counts: countByStatus(rows),
  };
}
