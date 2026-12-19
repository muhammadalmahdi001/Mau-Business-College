// B7 QMS-033 evidence register: owner, date, source, version, approval status and classification for every piece of quality evidence.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b7-evr-rules.js";

export const STAFF = [
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
  "REGISTRAR",
  "HR_OFFICER",
  "ICT_ADMIN",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "COUNSELLOR",
  "FINANCE_OFFICER",
  "ADMISSIONS_OFFICER",
  "BOARD_MEMBER",
  "REGULATORY_INSPECTOR",
] as const;
export const SUBMIT = [
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "REGISTRAR",
  "HR_OFFICER",
  "ICT_ADMIN",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "COUNSELLOR",
  "ADMISSIONS_OFFICER",
] as const;
export const APPROVE = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;

type File = { fileName: string; contentBase64: string } | null | undefined;
function seal(file: File) {
  if (!file)
    return {
      sha256: null as string | null,
      sizeBytes: null as number | null,
      fileName: null as string | null,
    };
  const buf = R.decode(file.contentBase64);
  if (!buf) fail(400, "The file could not be read.");
  if (buf.length > R.MAX_BYTES) fail(400, "Files are limited to 2 MB. Link larger files instead.");
  return { sha256: R.sha256(buf), sizeBytes: buf.length, fileName: file.fileName.slice(0, 160) };
}
export async function list(
  actor: Actor,
  f: { status?: string; standard?: string; q?: string } = {},
) {
  may(STAFF, actor, "The evidence register is for staff.");
  const now = new Date();
  const rows = await prisma.b7EvidenceRecord.findMany({
    where: {
      ...(f.status ? { approvalStatus: f.status } : {}),
      ...(f.standard ? { standardRefs: { has: f.standard } } : {}),
      ...(f.q ? { title: { contains: f.q, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 400,
  });
  const seen = rows.filter((r) => R.canSee(r.classification, actor.role, r.ownerId === actor.id));
  const who = await people(seen.flatMap((r) => [r.ownerId, r.approvedById]));
  const all = await prisma.b7EvidenceRecord.findMany({
    select: { standardRefs: true, approvalStatus: true, classification: true, ownerId: true },
  });
  return {
    standards: R.STANDARDS,
    classes: R.CLASSES,
    sources: R.SOURCES,
    canSubmit: (SUBMIT as readonly string[]).includes(actor.role),
    canApprove: (APPROVE as readonly string[]).includes(actor.role),
    hiddenCount: rows.length - seen.length,
    coverage: R.coverage(
      all.filter((r) => R.canSee(r.classification, actor.role, r.ownerId === actor.id)),
    ),
    items: seen.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      owner: nameOf(who, r.ownerId),
      mine: r.ownerId === actor.id,
      source: r.source,
      sourceRef: r.sourceRef,
      evidenceDate: r.evidenceDate,
      version: r.version,
      classification: r.classification,
      approvalStatus: r.approvalStatus,
      approvedBy: r.approvedById ? nameOf(who, r.approvedById) : null,
      approvedAt: r.approvedAt,
      rejectNote: r.rejectNote,
      sealed: !!r.sha256,
      sha256: r.sha256,
      standardRefs: r.standardRefs,
      retainUntil: r.retainUntil,
      stale: R.stale(r.evidenceDate, now),
    })),
  };
}
export async function create(actor: Actor, i: R.Draft & { file?: File }) {
  may(SUBMIT, actor, "Your role cannot add evidence.");
  const bad = R.problem(i, new Date());
  if (bad) fail(400, bad);
  if (i.source === "upload" && !i.file) fail(400, "Attach the file.");
  const s = seal(i.file);
  const code = await nextCode("b7EvidenceRecord", "EVD");
  const row = await prisma.b7EvidenceRecord.create({
    data: {
      code,
      title: clean(i.title),
      ownerId: actor.id,
      source: i.source,
      sourceRef: i.sourceRef?.trim() || s.fileName,
      evidenceDate: i.evidenceDate,
      classification: i.classification,
      standardRefs: i.standardRefs,
      retainUntil: i.retainUntil,
      sha256: s.sha256,
    },
  });
  await prisma.b7EvidenceVersion.create({
    data: {
      recordId: row.id,
      version: 1,
      sha256: s.sha256,
      sizeBytes: s.sizeBytes,
      fileName: s.fileName,
      note: "First version",
      addedById: actor.id,
    },
  });
  await audit(actor, "EVR_CREATE", "B7EvidenceRecord", row.id, {
    classification: i.classification,
  });
  return { id: row.id, code, sha256: s.sha256 };
}
async function load(id: string) {
  const r = await prisma.b7EvidenceRecord.findUnique({ where: { id } });
  if (!r) fail(404, "Evidence not found.");
  return r;
}
export async function move(
  actor: Actor,
  id: string,
  to: "submitted" | "approved" | "rejected",
  note = "",
) {
  const r = await load(id);
  if (!R.canSee(r.classification, actor.role, r.ownerId === actor.id))
    fail(404, "Evidence not found.");
  if (!R.canMove(r.approvalStatus, to))
    fail(409, `Evidence that is ${r.approvalStatus} cannot move to ${to}.`);
  if (to === "submitted") {
    if (r.ownerId !== actor.id) fail(403, "Only the owner submits evidence.");
    await prisma.b7EvidenceRecord.update({
      where: { id },
      data: { approvalStatus: "submitted", rejectNote: null },
    });
    const qa = await prisma.user.findMany({
      where: { role: "QA_OFFICER", isActive: true, id: { not: actor.id } },
      select: { id: true },
    });
    await notify(
      qa.map((u) => u.id),
      "Evidence waiting for approval",
      `${r.code} “${r.title}” was submitted.`,
    );
    return { status: "submitted" };
  }
  may(APPROVE, actor, "Only quality or senior staff decide on evidence.");
  const bad = R.approveProblem(r.ownerId, actor.id, r.classification, actor.role);
  if (bad) fail(403, bad);
  if (to === "rejected" && note.trim().length < 15)
    fail(400, "Say why it is rejected in at least 15 characters.");
  await prisma.b7EvidenceRecord.update({
    where: { id },
    data:
      to === "approved"
        ? {
            approvalStatus: "approved",
            approvedById: actor.id,
            approvedAt: new Date(),
            rejectNote: null,
          }
        : { approvalStatus: "rejected", rejectNote: note.trim() },
  });
  await notify([r.ownerId], `Evidence ${to}`, `${r.code} “${r.title}” was ${to}.`);
  await audit(actor, "EVR_" + to.toUpperCase(), "B7EvidenceRecord", id);
  return { status: to };
}
/** A new version replaces the file and returns an approved record to draft. */
export async function newVersion(
  actor: Actor,
  id: string,
  i: { note: string; file?: File; sourceRef?: string | null },
) {
  const r = await load(id);
  if (r.ownerId !== actor.id) fail(403, "Only the owner adds a version.");
  if (r.approvalStatus === "superseded") fail(409, "This record was superseded.");
  if (i.note.trim().length < 10) fail(400, "Say what changed in at least 10 characters.");
  if (!i.file && !(i.sourceRef ?? "").trim()) fail(400, "Attach a file or give the new location.");
  const s = seal(i.file);
  const version = r.version + 1;
  await prisma.b7EvidenceVersion.create({
    data: {
      recordId: id,
      version,
      sha256: s.sha256,
      sizeBytes: s.sizeBytes,
      fileName: s.fileName,
      note: i.note.trim(),
      addedById: actor.id,
    },
  });
  await prisma.b7EvidenceRecord.update({
    where: { id },
    data: {
      version,
      sha256: s.sha256 ?? r.sha256,
      sourceRef: i.sourceRef?.trim() || r.sourceRef,
      approvalStatus: "draft",
      approvedById: null,
      approvedAt: null,
    },
  });
  return { version };
}
export async function versions(actor: Actor, id: string) {
  const r = await load(id);
  if (!R.canSee(r.classification, actor.role, r.ownerId === actor.id))
    fail(404, "Evidence not found.");
  const vs = await prisma.b7EvidenceVersion.findMany({
    where: { recordId: id },
    orderBy: { version: "desc" },
  });
  const who = await people(vs.map((v) => v.addedById));
  return {
    items: vs.map((v) => ({
      version: v.version,
      sha256: v.sha256,
      sizeBytes: v.sizeBytes,
      fileName: v.fileName,
      note: v.note,
      addedBy: nameOf(who, v.addedById),
      at: v.createdAt,
    })),
  };
}
/** Re-upload a file to prove it is the one that was sealed. */
export async function verify(
  actor: Actor,
  id: string,
  file: { fileName: string; contentBase64: string },
) {
  const r = await load(id);
  if (!R.canSee(r.classification, actor.role, r.ownerId === actor.id))
    fail(404, "Evidence not found.");
  if (!r.sha256) fail(409, "No file was sealed for this evidence.");
  const buf = R.decode(file.contentBase64);
  if (!buf) fail(400, "The file could not be read.");
  const h = R.sha256(buf);
  return { matches: h === r.sha256, sealed: r.sha256, offered: h };
}
export async function supersede(actor: Actor, id: string, note: string) {
  may(APPROVE, actor, "Only quality or senior staff retire evidence.");
  const r = await load(id);
  if (!R.canMove(r.approvalStatus, "superseded"))
    fail(409, "Only approved evidence can be superseded.");
  if (note.trim().length < 15) fail(400, "Say why in at least 15 characters.");
  await prisma.b7EvidenceRecord.update({
    where: { id },
    data: { approvalStatus: "superseded", rejectNote: note.trim() },
  });
  await audit(actor, "EVR_SUPERSEDE", "B7EvidenceRecord", id);
  return { status: "superseded" };
}
