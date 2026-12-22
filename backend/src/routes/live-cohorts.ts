// Live Class cohorts an administrator creates by hand. Each is one SystemSetting row (no migration).
// Mounted in sync-contract.ts: /api/sync/live/cohorts manages them, and addAdminCohorts appends them to
// what GET /api/sync/live/sync returns, with the chosen trainer assigned so that trainer may create classes.
import { Router, type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { personOf } from "./integration-live.js";

const PREFIX = "live.cohort.";
const cohortSchema = z.object({
  name: z.string().trim().min(2).max(80),
  unitId: z.string().min(1),
  trainerId: z.string().min(1),
  studentIds: z.array(z.string()).max(500).default([]), // empty = everyone enrolled in the unit
});
type Stored = z.infer<typeof cohortSchema> & { code: string };

const include = {
  student: { select: { id: true, studentNumber: true, fullName: true } },
  trainer: { select: { id: true, staffNumber: true, fullName: true } },
  staff: { select: { staffNumber: true, fullName: true } },
} as const;

/** The Live Class accepts at most 40 characters. */
export function liveCohortCode(name: string, id: string): string {
  const clean = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `C-${clean.slice(0, 30)}-${id.slice(0, 6)}`;
}

async function stored(): Promise<{ id: string; cohort: Stored }[]> {
  const rows = await prisma.systemSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  return rows.map((r: { key: string; value: unknown }) => ({ id: r.key.slice(PREFIX.length), cohort: r.value as Stored }));
}

type SyncBody = {
  users: { externalId: string; name: string; role: string; active: boolean }[];
  cohorts: Record<string, { course: string; unit: string; members: string[] }>;
  trainerAssignments: { externalId: string; cohortId: string }[];
};

export async function withAdminCohorts<T extends SyncBody>(body: T): Promise<T> {
  const known = new Set(body.users.map((u) => u.externalId));
  const add = (p: { externalId: string; name: string; role: string }) => {
    if (known.has(p.externalId)) return;
    known.add(p.externalId);
    body.users.push({ externalId: p.externalId, name: p.name, role: p.role, active: true });
  };
  for (const { cohort } of await stored()) {
    const unit = await prisma.unit.findUnique({
      where: { id: cohort.unitId },
      select: { code: true, programme: { select: { slug: true } } },
    });
    const trainer = await prisma.trainer.findFirst({
      where: { id: cohort.trainerId, user: { isActive: true } },
      select: { user: { include } },
    });
    const lead = trainer ? personOf(trainer.user) : null;
    if (!unit || !lead || lead.role !== "trainer") continue;
    const students = await prisma.student.findMany({
      where: {
        academicStatus: "ACTIVE",
        user: { isActive: true },
        ...(cohort.studentIds.length
          ? { id: { in: cohort.studentIds } }
          : { enrollments: { some: { unitId: cohort.unitId, status: "in_progress" } } }),
      },
      select: { user: { include } },
      take: 500,
    });
    const members: string[] = [];
    for (const s of students) {
      const p = personOf(s.user);
      if (!p || p.role !== "student") continue;
      add(p);
      members.push(p.externalId);
    }
    add(lead);
    body.cohorts[cohort.code] = { course: unit.programme.slug, unit: unit.code, members };
    body.trainerAssignments.push({ externalId: lead.externalId, cohortId: cohort.code });
  }
  return body;
}

/** Runs before the /sync handler and extends its successful answer; the handler still checks the portal key. */
export function addAdminCohorts(_req: Request, res: Response, next: NextFunction) {
  const send = res.json.bind(res);
  res.json = ((body: Partial<SyncBody>) => {
    res.json = send;
    if (res.statusCode !== 200 || !body?.cohorts) return send(body);
    // on failure answer 500, so the Live Class keeps its last snapshot instead of dropping cohorts
    withAdminCohorts(body as SyncBody).then(send, () => {
      res.status(500);
      send({ error: "cohorts_unavailable" });
    });
    return res;
  }) as Response["json"];
  next();
}

export const liveCohortsRouter = Router();
const admin = [requireAuth, requireRole("SUPER_ADMIN", "ICT_ADMIN")];
const failed = (res: Response) => res.status(500).json({ message: "That did not work. Try again." });

liveCohortsRouter.get("/options", ...admin, async (_req, res) => {
  try {
    const [units, trainers, students] = await Promise.all([
      prisma.unit.findMany({ select: { id: true, code: true, title: true }, orderBy: { code: "asc" } }),
      prisma.trainer.findMany({
        where: { user: { isActive: true, role: "TRAINER" } },
        select: { id: true, fullName: true },
        orderBy: { fullName: "asc" },
      }),
      prisma.student.findMany({
        where: { academicStatus: "ACTIVE", user: { isActive: true } },
        select: { id: true, fullName: true, studentNumber: true },
        orderBy: { fullName: "asc" },
      }),
    ]);
    res.json({ units, trainers, students });
  } catch {
    failed(res);
  }
});

liveCohortsRouter.get("/", ...admin, async (_req, res) => {
  try {
    res.json({ cohorts: (await stored()).map(({ id, cohort }) => ({ id, ...cohort })) });
  } catch {
    failed(res);
  }
});

liveCohortsRouter.post("/", ...admin, async (req: AuthedRequest, res) => {
  const parsed = cohortSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Give the cohort a name, a unit and a trainer." });
  const d = parsed.data;
  try {
    const unit = await prisma.unit.findUnique({ where: { id: d.unitId }, select: { id: true } });
    if (!unit) return res.status(400).json({ message: "That unit does not exist." });
    const trainer = await prisma.trainer.findFirst({
      where: { id: d.trainerId, user: { isActive: true, role: "TRAINER" } },
      select: { id: true },
    });
    if (!trainer) return res.status(400).json({ message: "Choose an active trainer." });
    const id = randomUUID();
    const cohort: Stored = { ...d, studentIds: [...new Set(d.studentIds)], code: liveCohortCode(d.name, id) };
    await prisma.systemSetting.create({ data: { key: PREFIX + id, value: cohort } });
    await prisma.auditLog.create({
      data: { userId: req.user!.id, action: "LIVE_COHORT_CREATE", entityType: "LiveCohort", entityId: id, metadata: { code: cohort.code } },
    });
    res.status(201).json({ cohort: { id, ...cohort } });
  } catch {
    failed(res);
  }
});

liveCohortsRouter.delete("/:id", ...admin, async (req: AuthedRequest, res) => {
  try {
    const done = await prisma.systemSetting.deleteMany({ where: { key: PREFIX + req.params.id } });
    if (!done.count) return res.status(404).json({ message: "Cohort not found." });
    await prisma.auditLog.create({
      data: { userId: req.user!.id, action: "LIVE_COHORT_REMOVE", entityType: "LiveCohort", entityId: req.params.id },
    });
    res.json({ ok: true });
  } catch {
    failed(res);
  }
});
