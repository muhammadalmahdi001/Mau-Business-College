// A33 EXM042 — secure document storage: papers, marking schemes and answer keys are stored AES-256-GCM encrypted; reads respect the paper-access policy and are logged.
import { prisma } from "./prisma.js";
import { decryptDoc, docProblem, encryptDoc } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { paperAccessProblem } from "./exam-content-restriction-service.js";
import { logExamAccess } from "./exam-access-log-service.js";

const secret = () =>
  process.env.EXAM_DOC_KEY ||
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV === "production" ? "" : "dev-only-exam-doc-key");
export async function storeDocument(
  input: { assessmentId: string; kind: string; title: string; body: string },
  actorId: string,
) {
  const bad = docProblem(input);
  if (bad) fail(400, bad);
  if (!secret()) fail(500, "Document storage is not configured (set EXAM_DOC_KEY).");
  if (
    !(await prisma.assessment.findUnique({
      where: { id: input.assessmentId },
      select: { id: true },
    }))
  )
    fail(404, "Assessment not found.");
  const enc = encryptDoc(input.body, secret());
  const row = await prisma.examSecureDocument.create({
    data: {
      assessmentId: input.assessmentId,
      kind: input.kind,
      title: input.title.trim(),
      ...enc,
      createdById: actorId,
    },
    select: { id: true, kind: true, title: true, contentHash: true, createdAt: true },
  });
  await logExamAccess({
    assessmentId: input.assessmentId,
    userId: actorId,
    kind: "document_stored",
    detail: input.kind,
  });
  await audit(actorId, "EXAM_DOCUMENT_STORED", "ExamSecureDocument", row.id);
  return row;
}
export async function readDocument(id: string, user: { id: string; role: string }) {
  const d = await prisma.examSecureDocument.findUnique({ where: { id } });
  if (!d) return fail(404, "Document not found.");
  const denied = await paperAccessProblem(user, d.assessmentId, { candidate: false });
  if (denied) {
    await logExamAccess({
      assessmentId: d.assessmentId,
      userId: user.id,
      kind: "document_denied",
      detail: denied,
      allowed: false,
    });
    fail(403, denied);
  }
  let body: string;
  try {
    body = decryptDoc(d, secret());
  } catch {
    return fail(500, "The document could not be decrypted (wrong key or damaged record).");
  }
  await logExamAccess({
    assessmentId: d.assessmentId,
    userId: user.id,
    kind: "document_read",
    detail: d.kind,
  });
  return { id: d.id, kind: d.kind, title: d.title, body, contentHash: d.contentHash };
}
export const listDocuments = (assessmentId: string) =>
  prisma.examSecureDocument.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      kind: true,
      title: true,
      contentHash: true,
      createdById: true,
      createdAt: true,
    },
  });
