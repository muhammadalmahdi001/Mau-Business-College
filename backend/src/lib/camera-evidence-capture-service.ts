// A43 MOB012 — camera evidence capture: a photo or video taken in the app is registered as evidence for an assignment with capture time, optional location and a SHA-256 so later tampering is detectable. The camera itself needs a real phone.
import { prisma } from "./prisma.js";
import { evidenceProblems } from "./a43-mob-rules.js";
import { fail, type Actor } from "./a43-kit.js";
export async function register(
  actor: Actor,
  i: {
    assetId: string;
    assignmentId?: string;
    capturedAt: Date;
    latitude?: number | null;
    longitude?: number | null;
    deviceNote?: string;
  },
  now = new Date(),
) {
  const up = await prisma.a43MobileUpload.findFirst({
    where: { userId: actor.id, assetId: i.assetId, status: "done" },
  });
  const asset = await prisma.mediaAsset.findUnique({ where: { id: i.assetId } });
  if (!up || !asset || asset.ownerUserId !== actor.id || !asset.sha256)
    return fail(404, "Upload the photo or video first.");
  const pr = evidenceProblems(
    {
      capturedAt: i.capturedAt,
      mimeType: asset.mimeType,
      latitude: i.latitude,
      longitude: i.longitude,
      bytes: asset.sizeBytes,
    },
    now,
  );
  if (pr.length) fail(400, pr.join(" "));
  if (
    await prisma.a43EvidenceCapture.findFirst({ where: { sha256: asset.sha256, userId: actor.id } })
  )
    fail(409, "You already registered this exact file.");
  return prisma.a43EvidenceCapture.create({
    data: {
      userId: actor.id,
      uploadId: up.id,
      assignmentId: i.assignmentId ?? null,
      capturedAt: i.capturedAt,
      latitude: i.latitude ?? null,
      longitude: i.longitude ?? null,
      deviceNote: i.deviceNote?.slice(0, 200) ?? null,
      sha256: asset.sha256,
    },
  });
}
export async function mine(actor: Actor, assignmentId?: string) {
  return prisma.a43EvidenceCapture.findMany({
    where: { userId: actor.id, ...(assignmentId ? { assignmentId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function verify(actor: Actor, id: string) {
  const e = await prisma.a43EvidenceCapture.findUnique({ where: { id } });
  if (!e) return fail(404, "Evidence not found.");
  if (e.userId !== actor.id && actor.role === "STUDENT") fail(403, "Not yours.");
  const up = await prisma.a43MobileUpload.findUnique({ where: { id: e.uploadId } });
  const asset = up?.assetId
    ? await prisma.mediaAsset.findUnique({ where: { id: up.assetId } })
    : null;
  return {
    id,
    intact: !!asset && asset.sha256 === e.sha256,
    capturedAt: e.capturedAt,
    location: e.latitude != null ? { lat: e.latitude, lng: e.longitude } : null,
    sha256: e.sha256,
  };
}
