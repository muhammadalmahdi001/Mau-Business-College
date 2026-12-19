// TP007 — lesson media: upload, signed-URL serving, library, delete.
//
// Uploads are streamed to disk (see lib/media-storage.ts), not buffered, and
// are sent as the raw request body:
//   POST /api/media/upload?courseId=<id>
//   Content-Type: <the file's MIME type>      X-File-Name: <encodeURIComponent(name)>
// (a raw body, not multipart, so no extra dependency is needed and large
// videos never sit fully in memory.)
import { Router } from "express";
import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { canAccessCourseContent, canTeachCourse, teachingCourseFilter, trainerIdForUser } from "../lib/course-access.js";
import { classifyUpload, isInlineKind, magicMatches, maxBytesFor, sanitizeFilename } from "../lib/media-policy.js";
import { removeFromDisk, resolveStoragePath, streamToDisk, UploadTooLargeError } from "../lib/media-storage.js";
import { mediaUrl, verifyMediaToken } from "../lib/signed-url.js";
import { contentDisposition } from "../lib/content-disposition.js";
import { isInUse, usageMessage } from "../lib/media-usage.js";
import { findAssetUsage } from "../lib/media-usage-db.js";
import { beforeUpload, afterUpload, removeFile } from "../lib/file-intake-service.js"; // A36 FIL005/006/007/008/010/018/024/026/027/035
import { checkFileAccess, servableByToken } from "../lib/file-access-gate.js"; // A36 FIL034/035/027/005

export const mediaRouter = Router();

function present(a: { id: string; kind: string; mimeType: string; originalName: string; sizeBytes: number; courseId: string | null; createdAt: Date }) {
  return { id: a.id, kind: a.kind, mimeType: a.mimeType, name: a.originalName, sizeBytes: a.sizeBytes, courseId: a.courseId, createdAt: a.createdAt, url: mediaUrl(a.id) };
}

// A26 REG013: QA officers upload compliance evidence (no course); course uploads stay trainer-only.
mediaRouter.post("/upload", requireAuth, async (req: AuthedRequest, res) => {
  // A38 SUP009: anyone signed in may upload a small supporting file with ?purpose=support (ticket attachments, appointment evidence); course media stays trainer/QA/admin only.
  const mediaStaff = ["TRAINER", "SUPER_ADMIN", "QA_OFFICER"].includes(req.user!.role), supportUpload = req.query.purpose === "support" && !mediaStaff;
  if (!mediaStaff && !supportUpload) return res.status(403).json({ message: "You do not have permission to do that." });
  if (supportUpload && (req.query.courseId || Number(req.headers["content-length"] ?? 0) > 10 * 1048576)) return res.status(413).json({ message: "Supporting files are limited to 10 MB and cannot be attached to a course." });
  const mime = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  let filename = "upload";
  try {
    filename = sanitizeFilename(decodeURIComponent(String(req.headers["x-file-name"] ?? "upload")));
  } catch {
    return res.status(400).json({ message: "X-File-Name must be URI-encoded." });
  }

  const cls = classifyUpload(mime, filename);
  if (!cls.ok) return res.status(cls.status).json({ message: cls.message });

  const courseId = typeof req.query.courseId === "string" ? req.query.courseId : undefined;
  if (courseId && req.user!.role === "QA_OFFICER") {
    return res.status(403).json({ message: "Evidence uploads are not tied to a course." });
  }
  if (courseId && !(await canTeachCourse(req.user!, courseId))) {
    return res.status(403).json({ message: "You don't teach that course." });
  }

  const limit = maxBytesFor(cls.kind);
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > limit) {
    return res.status(413).json({ message: `That ${cls.kind} file is larger than the ${Math.round(limit / 1048576)} MB limit.` });
  }

  try { await beforeUpload(req.user!.id, courseId ?? null, declared); } // A36 FIL006/007/008 — allowances are checked before any byte is stored
  catch (e) { return res.status((e as { status?: number }).status ?? 500).json({ message: (e as Error).message }); }

  const storageKey = `${randomBytes(16).toString("hex")}${cls.ext}`;
  try {
    const stored = await streamToDisk(req as unknown as Readable, storageKey, limit);
    if (stored.bytes === 0) {
      await removeFromDisk(storageKey);
      return res.status(400).json({ message: "The uploaded file is empty." });
    }
    if (!magicMatches(cls.mime, stored.head)) {
      await removeFromDisk(storageKey);
      return res.status(415).json({ message: "The file's contents don't match its declared type." });
    }
    const asset = await prisma.mediaAsset.create({
      data: {
        ownerUserId: req.user!.id,
        courseId: courseId ?? null,
        originalName: filename,
        mimeType: cls.mime,
        kind: cls.kind,
        sizeBytes: stored.bytes,
        storageKey,
        sha256: stored.sha256,
      },
    });
    const intake = await afterUpload(asset, courseId ? "lecture" : req.user!.role === "QA_OFFICER" ? "evidence" : "upload", req.ip); // A36 FIL005/010/018/024/035
    if (intake.blocked) return res.status(422).json({ message: intake.message });
    res.status(201).json({ ...present(asset), duplicates: intake.duplicates, scanStatus: intake.scanStatus });
  } catch (err) {
    if (err instanceof UploadTooLargeError) {
      return res.status(413).json({ message: `That ${cls.kind} file is larger than the ${Math.round(limit / 1048576)} MB limit.` });
    }
    console.error("media upload failed", err);
    res.status(500).json({ message: "The upload failed. Please try again." });
  }
});

// The trainer's own library (optionally one course's), for re-using uploads.
mediaRouter.get("/mine", requireAuth, requireRole("TRAINER", "SUPER_ADMIN"), async (req: AuthedRequest, res) => {
  const courseId = typeof req.query.courseId === "string" ? req.query.courseId : undefined;
  const assets = await prisma.mediaAsset.findMany({
    // A6: inside a course the file library is shared by everyone who teaches it (lead, co-trainers, assistants).
    where: courseId && (await canTeachCourse(req.user!, courseId)) ? { courseId } : { ownerUserId: req.user!.id, ...(courseId ? { courseId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(await hideBinned(assets).then((a) => a.map(present)));
});

// A36 FIL027 — files in the recovery bin disappear from the libraries.
async function hideBinned<T extends { id: string }>(assets: T[]): Promise<T[]> {
  if (!assets.length) return assets;
  const gone = new Set((await prisma.fileMeta.findMany({ where: { assetId: { in: assets.map((a) => a.id) }, deletedAt: { not: null } }, select: { assetId: true } })).map((m) => m.assetId));
  return assets.filter((a) => !gone.has(a.id));
}

// LMS008 — the central repository: searchable, paginated, and visible beyond the uploader.
// Trainers see their own uploads plus files attached to courses they teach; oversight roles see everything.
const LIBRARY_ROLES = ["TRAINER", "SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "QA_OFFICER", "ICT_ADMIN"];
mediaRouter.get("/library", requireAuth, requireRole(...LIBRARY_ROLES), async (req: AuthedRequest, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const kind = typeof req.query.kind === "string" && ["video", "audio", "image", "document", "archive"].includes(req.query.kind) ? req.query.kind : undefined;
  const courseId = typeof req.query.courseId === "string" ? req.query.courseId : undefined;
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query.pageSize) || 24)));

  const and: object[] = [];
  if (req.user!.role === "TRAINER") {
    const trainerId = await trainerIdForUser(req.user!.id);
    const taught = trainerId ? await prisma.course.findMany({ where: teachingCourseFilter(trainerId), select: { id: true } }) : [];
    and.push({ OR: [{ ownerUserId: req.user!.id }, { courseId: { in: taught.map((c) => c.id) } }] });
  }
  if (q) and.push({ originalName: { contains: q, mode: "insensitive" } });
  if (kind) and.push({ kind });
  if (courseId) and.push({ courseId });
  const where = and.length ? { AND: and } : {};

  const [total, assets] = await Promise.all([
    prisma.mediaAsset.count({ where }),
    prisma.mediaAsset.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  res.json({ total, page, pageSize, items: (await hideBinned(assets)).map(present) });
});

// Fresh signed URL for an asset the caller may see.
mediaRouter.get("/:id/url", requireAuth, async (req: AuthedRequest, res) => {
  const asset = await prisma.mediaAsset.findUnique({ where: { id: req.params.id } });
  if (!asset) return res.status(404).json({ message: "File not found." });
  const allowed =
    asset.ownerUserId === req.user!.id ||
    req.user!.role === "SUPER_ADMIN" ||
    (!!asset.courseId && (await canAccessCourseContent(req.user!, asset.courseId)));
  if (!allowed) return res.status(403).json({ message: "You don't have access to that file." });
  const gate = await checkFileAccess(req.user!, asset, "view", req.ip); // A36 FIL034/035/027/005 — bin, quarantine and exam-file rules, and the access log
  if (!gate.allowed) return res.status(403).json({ message: gate.reason });
  res.json(present(asset));
});

// Serves the bytes. Authorised by the signed token minted for an allowed viewer.
// res.sendFile handles Range requests, which is what lets video seeking work.
mediaRouter.get("/file/:id", async (req, res) => {
  if (!verifyMediaToken(req.params.id, req.query.t)) {
    return res.status(403).json({ message: "This link has expired or is invalid." });
  }
  const asset = await prisma.mediaAsset.findUnique({ where: { id: req.params.id } });
  const abs = asset ? resolveStoragePath(asset.storageKey) : null;
  if (!asset || !abs) return res.status(404).json({ message: "File not found." });
  const live = await servableByToken(asset.id); // A36 FIL027/005 — a binned or quarantined file can't be fetched even with an unexpired link
  if (!live.allowed) return res.status(403).json({ message: live.reason });

  const inline = isInlineKind(asset.kind, asset.mimeType);
  res.sendFile(
    abs,
    {
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", asset.originalName),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    },
    (err: unknown) => {
      if (err && !res.headersSent) res.status(404).json({ message: "File not found." });
    }
  );
});

mediaRouter.delete("/:id", requireAuth, requireRole("TRAINER", "SUPER_ADMIN"), async (req: AuthedRequest, res) => {
  const asset = await prisma.mediaAsset.findUnique({ where: { id: req.params.id } });
  if (!asset) return res.status(404).json({ message: "File not found." });
  if (asset.ownerUserId !== req.user!.id && req.user!.role !== "SUPER_ADMIN") {
    return res.status(403).json({ message: "Only the uploader can delete this file." });
  }

  // A11 TRN008: refuse while ANY record still points at it (lessons, attachments, submissions, feedback, evidence).
  const usage = await findAssetUsage(asset.id);
  if (isInUse(usage)) return res.status(409).json({ message: usageMessage(usage), usage });

  // A36 FIL026/027 — sensitive files wait for a second approver; everything else goes to the 30-day recovery bin instead of vanishing.
  try {
    const out = await removeFile(req.user!, asset.id, typeof req.query.reason === "string" ? req.query.reason : undefined);
    if (out.pending) return res.status(202).json({ message: "This file needs a second person's approval before it is deleted. A request has been sent.", requestId: out.requestId });
    res.status(204).send();
  } catch (e) { res.status((e as { status?: number }).status ?? 500).json({ message: (e as Error).message }); }
});
