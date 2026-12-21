import { beforeUpload, afterUpload } from "../lib/file-intake-service.js"; // A36 FIL
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  CurriculumError,
  createCompetency,
  deleteCompetency,
  industryVerify,
  mapUnits,
  recordCompetency,
  reviewEvidence,
  reviewerMayReview,
  submitEvidence,
  taughtUnitIds,
  updateCompetency,
} from "../lib/curriculum-coverage-db.js";
import type { Readable } from "node:stream";
import { randomBytes } from "node:crypto";
import {
  classifyUpload,
  magicMatches,
  maxBytesFor,
  sanitizeFilename,
} from "../lib/media-policy.js"; // A10 STU033
import { removeFromDisk, streamToDisk, UploadTooLargeError } from "../lib/media-storage.js";
import { mediaUrl } from "../lib/signed-url.js";
import {
  evidenceFilesVerdict,
  MAX_EVIDENCE_FILE_MB,
  REVIEW_ANY_STUDENT,
} from "../lib/evidence-rules.js";

export const competencyRouter = Router();

function fail(res: import("express").Response, err: unknown) {
  if (err instanceof CurriculumError)
    return res.status(err.status).json({ message: err.message, code: err.code });
  throw err;
}

// A student's own passport — evidence-backed record, not just a transcript
// grade. Verification (trainer/industry) is a separate, explicit step, never
// inferred from a score alone.
competencyRouter.get("/passport/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const records = await prisma.competencyRecord.findMany({
    where: { studentId: student.id },
    include: { competency: true },
    orderBy: { createdAt: "desc" },
  });
  res.json(records);
});

const recordSchema = z.object({
  studentId: z.string(),
  competencyId: z.string(),
  level: z.enum(["developing", "competent", "advanced", "auto"]), // A38 CMP031: "auto" = pick the level from the score using the competency grading scale
  evidenceSummary: z.string().optional(),
  assessmentScore: z.number().min(0).max(100).optional(),
});

// Only a trainer or examiner can write a competency record, and only a
// trainer's own sign-off counts as trainerVerifiedById — never auto-set from
// an AI tutor interaction.
competencyRouter.post(
  "/records",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = recordSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid competency record." });
    try {
      const { record, created } = await recordCompetency(req.user!, parsed.data);
      res.status(created ? 201 : 200).json(record);
    } catch (err) {
      return fail(res, err);
    }
  },
);

const competencySchema = z.object({
  programmeId: z.string(),
  name: z.string().min(2),
  description: z.string().optional(),
});

competencyRouter.post(
  "/",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = competencySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid competency." });
    try {
      res.status(201).json(await createCompetency(req.user!, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);

// CMP005 — edit and delete (a competency with student records, evidence, questions or microcredentials cannot be deleted).
const competencyPatchSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().nullable().optional(),
});

competencyRouter.patch(
  "/:id",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = competencyPatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid competency." });
    try {
      res.json(await updateCompetency(req.user!, req.params.id, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);

competencyRouter.delete(
  "/:id",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      await deleteCompetency(req.user!, req.params.id);
      res.status(204).send();
    } catch (err) {
      return fail(res, err);
    }
  },
);

// ---------------------------------------------------------------------------
// TP009 — Competency mapping: the actual curriculum-to-competency map.
// Previously Competency only linked to Programme; there was no record of
// *which units* build towards a competency, so the only "mapping UI" that
// existed was the student's read-only passport. Trainers know their own
// unit's content best, so mapping is open to TRAINER as well as the
// coordinator-level roles that can create/edit the competencies themselves.
// ---------------------------------------------------------------------------

competencyRouter.get("/programme/:programmeId", requireAuth, async (req, res) => {
  const competencies = await prisma.competency.findMany({
    where: { programmeId: req.params.programmeId },
    include: {
      unitCompetencies: { include: { unit: { select: { id: true, title: true, code: true } } } },
    },
    orderBy: { name: "asc" },
  });
  res.json(
    competencies.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      units: c.unitCompetencies.map((uc) => uc.unit),
    })),
  );
});

// The full unit × competency matrix for a programme — everything the
// mapping UI needs in one call: every unit, every competency, and which
// cells are already checked.
competencyRouter.get("/programme/:programmeId/matrix", requireAuth, async (req, res) => {
  const [units, competencies, mappings] = await Promise.all([
    prisma.unit.findMany({
      where: { programmeId: req.params.programmeId },
      select: { id: true, code: true, title: true },
      orderBy: { code: "asc" },
    }),
    prisma.competency.findMany({
      where: { programmeId: req.params.programmeId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.unitCompetency.findMany({
      where: { competency: { programmeId: req.params.programmeId } },
      select: { unitId: true, competencyId: true },
    }),
  ]);
  res.json({
    units,
    competencies,
    mapped: mappings.map((m) => `${m.unitId}:${m.competencyId}`),
  });
});

const mapUnitsSchema = z.object({ unitIds: z.array(z.string()) });

// Replaces the full set of units mapped to this competency with the given
// list — simplest correct semantics for a checkbox-grid UI (each save sends
// the row's current checked state, not a diff).
competencyRouter.put(
  "/:id/map-units",
  requireAuth,
  requireRole("TRAINER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = mapUnitsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide a list of unit IDs." });
    try {
      const updated = await mapUnits(req.user!, req.params.id, parsed.data.unitIds);
      res.json({
        id: updated!.id,
        name: updated!.name,
        units: updated!.unitCompetencies.map((uc) => uc.unit),
      });
    } catch (err) {
      return fail(res, err);
    }
  },
);

// Employer-side industry verification of a competency (e.g. after attachment).
competencyRouter.patch(
  "/records/:id/industry-verify",
  requireAuth,
  requireRole("EMPLOYER"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await industryVerify(req.user!, req.params.id));
    } catch (err) {
      return fail(res, err);
    }
  },
);

// LMS035 — microcredentials: stackable, short credentials tied to a
// competency (optional). Distinct from the full Certificate model, which
// represents a whole qualification.
const microcredentialSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  competencyId: z.string().optional(),
});

competencyRouter.post(
  "/microcredentials",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = microcredentialSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid microcredential." });
    const mc = await prisma.microcredential.create({ data: parsed.data });
    res.status(201).json(mc);
  },
);

competencyRouter.get("/microcredentials", requireAuth, async (_req, res) => {
  const list = await prisma.microcredential.findMany({ orderBy: { name: "asc" } });
  res.json(list);
});

const awardMicroSchema = z.object({ studentId: z.string(), microcredentialId: z.string() });

competencyRouter.post(
  "/microcredentials/award",
  requireAuth,
  requireRole("TRAINER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = awardMicroSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Choose a student and microcredential." });
    const award = await prisma.studentMicrocredential.upsert({
      where: {
        studentId_microcredentialId: {
          studentId: parsed.data.studentId,
          microcredentialId: parsed.data.microcredentialId,
        },
      },
      update: {},
      create: { ...parsed.data, awardedById: req.user!.id },
    });
    res.status(201).json(award);
  },
);

competencyRouter.get("/microcredentials/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const awards = await prisma.studentMicrocredential.findMany({
    where: { studentId: student.id },
    include: { microcredential: true },
    orderBy: { awardedAt: "desc" },
  });
  res.json(awards);
});

// SP022 — competency evidence portfolio: a student-initiated submission,
// kept separate from CompetencyRecord (which only a trainer/examiner can
// write directly). Accepting a submission below creates or upgrades a real
// CompetencyRecord; it never happens automatically from the submission alone.
const evidenceSchema = z.object({
  competencyId: z.string(),
  description: z.string().trim().min(5).max(4000),
  evidenceUrl: z
    .string()
    .url()
    .optional()
    .or(z.literal(""))
    .transform((v) => v || undefined),
  fileAssetIds: z.array(z.string()).max(10).optional(), // A10 STU033
});

competencyRouter.post("/evidence", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = evidenceSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Describe the evidence (min 5 characters)." });
  try {
    // A10 — attached files must be this student's own uploads, not used on another submission
    const ids = [...new Set(parsed.data.fileAssetIds ?? [])];
    if (ids.length) {
      const assets = await prisma.mediaAsset.findMany({
        where: { id: { in: ids } },
        select: { id: true, ownerUserId: true },
      });
      const used = await prisma.competencyEvidence.findMany({
        where: { fileAssetIds: { hasSome: ids } },
        select: { fileAssetIds: true },
      });
      const v = evidenceFilesVerdict(
        ids,
        req.user!.id,
        new Map(assets.map((a) => [a.id, a])),
        new Set(used.flatMap((u) => u.fileAssetIds)),
      );
      if (!v.ok) return res.status(v.status).json({ message: v.message });
    }
    res.status(201).json(await submitEvidence(req.user!.id, { ...parsed.data, fileAssetIds: ids }));
  } catch (err) {
    return fail(res, err);
  }
});

// A10 (STU033) — upload one practical-evidence file (photo, video, document) as a raw body, like assignment files.
// The file belongs to the student until a submission attaches it; only the student and a reviewer of that submission can open it.
competencyRouter.post("/evidence/files", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!student) return res.status(403).json({ message: "Only students can upload evidence." });
  const mime = String(req.headers["content-type"] ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  let filename = "evidence";
  try {
    filename = sanitizeFilename(
      decodeURIComponent(String(req.headers["x-file-name"] ?? "evidence")),
    );
  } catch {
    return res.status(400).json({ message: "X-File-Name must be URI-encoded." });
  }
  const cls = classifyUpload(mime, filename);
  if (!cls.ok) return res.status(cls.status).json({ message: cls.message });
  const limit = Math.min(maxBytesFor(cls.kind), MAX_EVIDENCE_FILE_MB * 1048576);
  try {
    await beforeUpload(req.user!.id, null, Number(req.headers["content-length"] ?? 0));
  } catch (e) {
    return res
      .status((e as { status?: number }).status ?? 500)
      .json({ message: (e as Error).message });
  } // A36 FIL006/007
  const storageKey = `${randomBytes(16).toString("hex")}${cls.ext}`;
  try {
    const stored = await streamToDisk(req as unknown as Readable, storageKey, limit);
    if (stored.bytes === 0) {
      await removeFromDisk(storageKey);
      return res.status(400).json({ message: "The uploaded file is empty." });
    }
    if (!magicMatches(cls.mime, stored.head)) {
      await removeFromDisk(storageKey);
      return res
        .status(415)
        .json({ message: "The file's contents don't match its declared type." });
    }
    const asset = await prisma.mediaAsset.create({
      data: {
        ownerUserId: req.user!.id,
        courseId: null,
        originalName: filename,
        mimeType: cls.mime,
        kind: cls.kind,
        sizeBytes: stored.bytes,
        storageKey,
        sha256: stored.sha256,
      },
    });
    const intake = await afterUpload(asset, "evidence", req.ip); // A36 FIL005/010/018/035
    if (intake.blocked) return res.status(422).json({ message: intake.message });
    res
      .status(201)
      .json({
        id: asset.id,
        name: asset.originalName,
        sizeBytes: asset.sizeBytes,
        kind: asset.kind,
        mimeType: asset.mimeType,
      });
  } catch (err) {
    await removeFromDisk(storageKey).catch(() => undefined);
    if (err instanceof UploadTooLargeError)
      return res
        .status(413)
        .json({ message: `That file is larger than the ${Math.round(limit / 1048576)} MB limit.` });
    res.status(500).json({ message: "The upload failed. Please try again." });
  }
});

// A short-lived link to one evidence file: its owner, or a reviewer allowed to see that student's evidence.
competencyRouter.get(
  "/evidence/files/:assetId/url",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const asset = await prisma.mediaAsset.findUnique({ where: { id: req.params.assetId } });
    if (!asset) return res.status(404).json({ message: "File not found." });
    let allowed = asset.ownerUserId === req.user!.id;
    if (!allowed) {
      const ev = await prisma.competencyEvidence.findFirst({
        where: { fileAssetIds: { has: asset.id } },
        select: { studentId: true },
      });
      allowed = !!ev && (await reviewerMayReview(req.user!, ev.studentId));
    }
    if (!allowed) return res.status(403).json({ message: "You don't have access to that file." });
    res.json({
      id: asset.id,
      name: asset.originalName,
      mimeType: asset.mimeType,
      kind: asset.kind,
      sizeBytes: asset.sizeBytes,
      url: mediaUrl(asset.id),
    });
  },
);

competencyRouter.get("/evidence/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const evidence = await prisma.competencyEvidence.findMany({
    where: { studentId: student.id },
    include: { competency: true },
    orderBy: { submittedAt: "desc" },
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: evidence.flatMap((e) => e.fileAssetIds) } },
    select: { id: true, originalName: true },
  });
  const nameOf = new Map(assets.map((a) => [a.id, a.originalName]));
  res.json(
    evidence.map((e) => ({
      ...e,
      files: e.fileAssetIds.map((id) => ({ assetId: id, name: nameOf.get(id) ?? "File" })),
    })),
  );
});

competencyRouter.get(
  "/evidence/pending",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    // A10 — a trainer sees pending evidence only from students on units they teach
    const scope = REVIEW_ANY_STUDENT.has(req.user!.role)
      ? {}
      : {
          student: {
            enrollments: {
              some: {
                unitId: { in: [...(await taughtUnitIds(req.user!.id))] },
                status: { not: "withdrawn" },
              },
            },
          },
        };
    const pending = await prisma.competencyEvidence.findMany({
      where: { status: "pending", ...scope },
      include: { competency: true, student: { select: { fullName: true, studentNumber: true } } },
      orderBy: { submittedAt: "asc" },
      take: 500,
    });
    // A16 (CBA008) — the reviewer sees each file's type and size as well as its name
    const assets = await prisma.mediaAsset.findMany({
      where: { id: { in: pending.flatMap((e) => e.fileAssetIds) } },
      select: { id: true, originalName: true, kind: true, mimeType: true, sizeBytes: true },
    });
    const meta = new Map(assets.map((a) => [a.id, a]));
    res.json(
      pending.map((e) => ({
        ...e,
        files: e.fileAssetIds.map((id) => {
          const a = meta.get(id);
          return {
            assetId: id,
            name: a?.originalName ?? "File",
            kind: a?.kind ?? null,
            mimeType: a?.mimeType ?? null,
            sizeBytes: a?.sizeBytes ?? null,
          };
        }),
      })),
    );
  },
);

const reviewSchema = z.object({
  decision: z.enum(["accepted", "rejected"]),
  reviewNote: z.string().optional(),
  awardLevel: z.enum(["competent", "advanced"]).default("competent"),
});

competencyRouter.patch(
  "/evidence/:id/review",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose accepted or rejected." });
    try {
      res.json(await reviewEvidence(req.user!, req.params.id, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);
