// A45 INTG023 — document-storage integration: files live in an S3-compatible bucket, not on the app server; the service checks the file type, size and name, hands the browser a short-lived signed upload link, confirms the upload, and signs download links only for people allowed to see that document; with no bucket configured it says so.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import {
  uploadProblems,
  objectKeyFor,
  presignUrl,
  clampExpiry,
  DOC_OWNERS,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  env,
  configured,
  notConfigured,
  mustTeachCourse,
  mustOpenCourse,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

const VARS =
  "STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_REGION, STORAGE_ACCESS_KEY and STORAGE_SECRET_KEY";
export const isConfigured = () =>
  configured([
    "STORAGE_ENDPOINT",
    "STORAGE_BUCKET",
    "STORAGE_REGION",
    "STORAGE_ACCESS_KEY",
    "STORAGE_SECRET_KEY",
  ]);
const sign = (method: "GET" | "PUT" | "DELETE", key: string, expires: number, now = new Date()) => {
  const u = new URL(env("STORAGE_ENDPOINT"));
  return presignUrl({
    method,
    host: u.host,
    path: `/${env("STORAGE_BUCKET")}/${key}`,
    region: env("STORAGE_REGION"),
    accessKey: env("STORAGE_ACCESS_KEY"),
    secretKey: env("STORAGE_SECRET_KEY"),
    now,
    expires: clampExpiry(expires),
    protocol: u.protocol.replace(":", ""),
  });
};
async function mayWrite(actor: Actor, ownerType: string, ownerRef: string) {
  if (ownerType === "course") return mustTeachCourse(actor, ownerRef);
  if (ownerType === "student") {
    if (actor.id !== ownerRef && !["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN"].includes(actor.role))
      fail(403, "You can only store your own documents.");
    return;
  }
  if (ownerType === "institution") {
    if (!["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "PRINCIPAL"].includes(actor.role))
      fail(403, "Only the registry can store institution documents.");
    return;
  }
  if (ownerType === "assignment") {
    const a = await prisma.assignment.findUnique({
      where: { id: ownerRef },
      select: { courseId: true },
    });
    if (!a) fail(404, "Assignment not found.");
    return mustOpenCourse(actor, a!.courseId as string);
  }
}
async function mayRead(actor: Actor, d: { ownerType: string; ownerRef: string; ownerId: string }) {
  if (d.ownerId === actor.id || ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"].includes(actor.role))
    return;
  if (d.ownerType === "course") return mustOpenCourse(actor, d.ownerRef);
  if (d.ownerType === "assignment") {
    const a = await prisma.assignment.findUnique({
      where: { id: d.ownerRef },
      select: { courseId: true },
    });
    if (a?.courseId) return mustOpenCourse(actor, a.courseId);
  }
  fail(404, "Document not found.");
}
export async function requestUpload(
  actor: Actor,
  i: { ownerType: string; ownerRef: string; fileName: string; mimeType: string; bytes: number },
  now = new Date(),
) {
  if (!isConfigured()) return notConfigured("Document storage", VARS);
  if (!(DOC_OWNERS as readonly string[]).includes(i.ownerType))
    fail(400, `ownerType must be one of ${DOC_OWNERS.join(", ")}.`);
  const p = uploadProblems(i);
  if (p.length) fail(400, p[0]);
  await mayWrite(actor, i.ownerType, i.ownerRef);
  const key = objectKeyFor({
    ownerType: i.ownerType,
    ownerRef: i.ownerRef,
    fileName: i.fileName,
    nonce: randomBytes(6).toString("hex"),
    now,
  });
  const row = await prisma.a45IntgStoredDocument.create({
    data: {
      provider: "s3",
      objectKey: key,
      ownerId: actor.id,
      ownerType: i.ownerType,
      ownerRef: i.ownerRef,
      fileName: i.fileName.slice(0, 120),
      mimeType: i.mimeType,
      bytes: i.bytes,
    },
  });
  await audit(actor.id, "intg.storage.request", "A45IntgStoredDocument", row.id, {
    bytes: i.bytes,
  });
  return {
    id: row.id,
    uploadUrl: sign("PUT", key, 300, now),
    method: "PUT",
    headers: { "content-type": i.mimeType },
    expiresInSeconds: 300,
  };
}
export async function confirm(
  actor: Actor,
  id: string,
  sha256?: string,
  head?: (key: string) => Promise<{ ok: boolean; bytes?: number }>,
) {
  const d = await prisma.a45IntgStoredDocument.findUnique({ where: { id } });
  if (!d || d.ownerId !== actor.id) return fail(404, "Document not found.");
  if (d.status !== "pending") return d;
  if (sha256 && !/^[0-9a-f]{64}$/i.test(sha256))
    fail(400, "The checksum must be a 64-character hex SHA-256.");
  if (head) {
    const h: { ok: boolean; bytes?: number } = await head(d.objectKey).catch(() => ({ ok: false }));
    if (!h.ok) {
      await reportOutcome("storage", false, "object missing after upload");
      return fail(409, "The file has not arrived in storage yet.");
    }
    if (h.bytes != null && h.bytes !== d.bytes)
      fail(409, "The stored file size does not match what you declared.");
  }
  await reportOutcome("storage", true);
  return prisma.a45IntgStoredDocument.update({
    where: { id },
    data: { status: "stored", sha256: sha256?.toLowerCase() ?? null },
  });
}
export async function downloadUrl(actor: Actor, id: string, now = new Date()) {
  if (!isConfigured()) return notConfigured("Document storage", VARS);
  const d = await prisma.a45IntgStoredDocument.findUnique({ where: { id } });
  if (!d || d.deletedAt || d.status !== "stored") return fail(404, "Document not found.");
  await mayRead(actor, d);
  await audit(actor.id, "intg.storage.download", "A45IntgStoredDocument", id, {});
  return { url: sign("GET", d.objectKey, 120, now), fileName: d.fileName, expiresInSeconds: 120 };
}
export async function remove(actor: Actor, id: string, now = new Date()) {
  const d = await prisma.a45IntgStoredDocument.findUnique({ where: { id } });
  if (!d || d.deletedAt) return fail(404, "Document not found.");
  if (d.ownerId !== actor.id && !["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(404, "Document not found.");
  await prisma.a45IntgStoredDocument.update({
    where: { id },
    data: { deletedAt: now, status: "deleted" },
  });
  await audit(actor.id, "intg.storage.delete", "A45IntgStoredDocument", id, {});
  return { deleted: true, deleteUrl: isConfigured() ? sign("DELETE", d.objectKey, 60, now) : null };
}
export async function list(actor: Actor, ownerType: string, ownerRef: string) {
  if (ownerType === "course") await mustOpenCourse(actor, ownerRef);
  else if (
    ownerType === "student" &&
    actor.id !== ownerRef &&
    !["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN"].includes(actor.role)
  )
    fail(403, "Not allowed.");
  return prisma.a45IntgStoredDocument.findMany({
    where: { ownerType, ownerRef, status: "stored", deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, fileName: true, mimeType: true, bytes: true, createdAt: true },
  });
}
export async function usage(actor: Actor) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgStoredDocument.groupBy({
    by: ["ownerType", "status"],
    _count: { _all: true },
    _sum: { bytes: true },
  });
  return {
    configured: isConfigured(),
    groups: g.map((x) => ({
      ownerType: x.ownerType,
      status: x.status,
      files: x._count._all,
      bytes: x._sum.bytes ?? 0,
    })),
  };
}
