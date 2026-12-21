import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { checkCpd } from "../lib/cpd-rules.js";

export const cpdRouter = Router();

cpdRouter.get("/mine", requireAuth, requireRole("TRAINER"), async (req: AuthedRequest, res) => {
  const trainer = await prisma.trainer.findUnique({ where: { userId: req.user!.id } });
  if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });

  const activities = await prisma.cpdActivity.findMany({
    where: { trainerId: trainer.id },
    orderBy: { completedAt: "desc" },
  });
  res.json(activities);
});

const cpdSchema = z.object({
  title: z.string().min(2),
  provider: z.string().optional(),
  hours: z.number(),
  completedAt: z.string().datetime(),
  evidenceUrl: z.string().max(2000).optional(),
});

cpdRouter.post("/mine", requireAuth, requireRole("TRAINER"), async (req: AuthedRequest, res) => {
  const parsed = cpdSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid CPD record." });

  const trainer = await prisma.trainer.findUnique({ where: { userId: req.user!.id } });
  if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });

  const check = checkCpd({ ...parsed.data, completedAt: new Date(parsed.data.completedAt) });
  if (!check.ok) return res.status(400).json({ message: check.message });
  const dup = await prisma.cpdActivity.findFirst({
    where: {
      trainerId: trainer.id,
      title: check.value.title,
      completedAt: check.value.completedAt,
    },
    select: { id: true },
  });
  if (dup)
    return res.status(409).json({ message: "You already logged this activity for that date." });
  const activity = await prisma.cpdActivity.create({
    data: { trainerId: trainer.id, ...check.value },
  });
  res.status(201).json(activity);
});

// A11 TRN048: a trainer can remove an entry they logged by mistake (there was no way to).
cpdRouter.delete(
  "/mine/:id",
  requireAuth,
  requireRole("TRAINER"),
  async (req: AuthedRequest, res) => {
    const trainer = await prisma.trainer.findUnique({ where: { userId: req.user!.id } });
    if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });
    const removed = await prisma.cpdActivity.deleteMany({
      where: { id: req.params.id, trainerId: trainer.id },
    });
    if (removed.count === 0) return res.status(404).json({ message: "Activity not found." });
    res.status(204).send();
  },
);

export const interventionsRouter = Router();

const noteSchema = z.object({
  studentId: z.string(),
  note: z.string().min(3),
  actionTaken: z.string().optional(),
});

interventionsRouter.post(
  "/",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Write a note." });

    const trainer = await prisma.trainer.findUnique({ where: { userId: req.user!.id } });
    if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });

    const note = await prisma.interventionNote.create({
      data: { ...parsed.data, trainerId: trainer.id },
    });
    res.status(201).json(note);
  },
);

interventionsRouter.get(
  "/student/:studentId",
  requireAuth,
  requireRole("TRAINER", "COUNSELLOR", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const notes = await prisma.interventionNote.findMany({
      where: { studentId: req.params.studentId },
      include: { trainer: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(notes);
  },
);
