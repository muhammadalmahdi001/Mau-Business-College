import { Router } from "express";
import { z } from "zod/v3";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { bcryptRounds, validatePassword } from "../lib/password-policy.js";
import { gatedStaffList } from "../lib/hr-minimisation-service.js"; // B3 ROOT-026 / HRM-028
import { assertBusinessRecordAccess } from "../lib/business-record-gate-service.js"; // B3 ROOT-026
import { Role } from "@prisma/client";

export const departmentsRouter = Router();

const DEPT_ADMIN_ROLES = ["PRINCIPAL", "HR_OFFICER", "SUPER_ADMIN"] as const;
const NON_STAFF_ROLES = new Set<Role>([
  Role.STUDENT,
  Role.APPLICANT,
  Role.ALUMNUS,
  Role.EMPLOYER,
  Role.OBSERVER,
]);
const departmentRolesSchema = z
  .array(z.nativeEnum(Role))
  .max(Object.values(Role).length)
  .refine((roles) => roles.every((role) => !NON_STAFF_ROLES.has(role)), {
    message: "Learner, employer and observer roles cannot be assigned to departments.",
  });

// LMS003 — every department comes back with the programmes it owns and a unit count, so the structure
// (department → programme → unit) is visible without a second call.
departmentsRouter.get("/", requireAuth, async (_req, res) => {
  const departments = await prisma.department.findMany({
    orderBy: { name: "asc" },
    include: {
      roles: { select: { role: true }, orderBy: { role: "asc" } },
      programmes: {
        select: { id: true, name: true, slug: true, _count: { select: { units: true } } },
        orderBy: { name: "asc" },
      },
    },
  });
  res.json(
    departments.map(({ programmes, roles, ...d }) => ({
      ...d,
      roles: roles.map(({ role }) => role),
      programmes: programmes.map(({ _count, ...p }) => ({ ...p, unitCount: _count.units })),
      unitCount: programmes.reduce((n, p) => n + p._count.units, 0),
    })),
  );
});

departmentsRouter.get(
  "/role-catalog",
  requireAuth,
  (_req, res) => {
    res.json(Object.values(Role).filter((role) => !NON_STAFF_ROLES.has(role)));
  },
);

const deptSchema = z.object({
  name: z.string().trim().min(2).max(120),
  headStaffId: z.string().optional(),
  roles: departmentRolesSchema.optional(),
});

async function headStaffExists(id: string | undefined) {
  return !id || (await prisma.user.findUnique({ where: { id }, select: { id: true } })) !== null;
}

departmentsRouter.post(
  "/",
  requireAuth,
  requireRole(...DEPT_ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = deptSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid department." });
    if (!(await headStaffExists(parsed.data.headStaffId)))
      return res.status(400).json({ message: "Head of department is not a known user." });
    if (await prisma.department.findUnique({ where: { name: parsed.data.name } }))
      return res.status(409).json({ message: "A department with that name already exists." });
    const { roles = [], ...data } = parsed.data;
    const dept = await prisma.department.create({
      data: {
        ...data,
        roles: { create: roles.map((role) => ({ role })) },
      },
      include: { roles: { select: { role: true } } },
    });
    res.status(201).json(dept);
  },
);

departmentsRouter.patch(
  "/:id",
  requireAuth,
  requireRole(...DEPT_ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = deptSchema
      .partial()
      .omit({ roles: true })
      .extend({ headStaffId: z.string().nullable().optional() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid department." });
    const existing = await prisma.department.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Department not found." });
    if (parsed.data.headStaffId && !(await headStaffExists(parsed.data.headStaffId)))
      return res.status(400).json({ message: "Head of department is not a known user." });
    if (
      parsed.data.name &&
      parsed.data.name !== existing.name &&
      (await prisma.department.findUnique({ where: { name: parsed.data.name } }))
    ) {
      return res.status(409).json({ message: "A department with that name already exists." });
    }
    res.json(await prisma.department.update({ where: { id: existing.id }, data: parsed.data }));
  },
);

departmentsRouter.put(
  "/:id/roles",
  requireAuth,
  requireRole(...DEPT_ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ roles: departmentRolesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose valid staff roles." });
    const department = await prisma.department.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });
    if (!department) return res.status(404).json({ message: "Department not found." });
    const roles = [...new Set(parsed.data.roles)];
    await prisma.$transaction(async (tx) => {
      await tx.departmentRole.deleteMany({ where: { departmentId: department.id } });
      if (roles.length) {
        await tx.departmentRole.createMany({
          data: roles.map((role) => ({ departmentId: department.id, role })),
        });
      }
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "DEPARTMENT_ROLES_SET",
          entityType: "Department",
          entityId: department.id,
          metadata: { roles },
        },
      });
    });
    res.json({ departmentId: department.id, roles });
  },
);

// Programmes can only be removed from a department by reassigning them; deleting a department that still
// owns programmes is refused rather than silently orphaning them.
departmentsRouter.delete(
  "/:id",
  requireAuth,
  requireRole(...DEPT_ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const dept = await prisma.department.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { programmes: true } } },
    });
    if (!dept) return res.status(404).json({ message: "Department not found." });
    if (dept._count.programmes > 0)
      return res
        .status(409)
        .json({
          message: `Move this department's ${dept._count.programmes} programme(s) elsewhere before deleting it.`,
        });
    await prisma.department.delete({ where: { id: dept.id } });
    res.status(204).end();
  },
);

// Replace the set of programmes a department owns. Programmes already in another department are moved here.
departmentsRouter.put(
  "/:id/programmes",
  requireAuth,
  requireRole(...DEPT_ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ programmeIds: z.array(z.string()).max(500) }).safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "programmeIds must be a list of programme IDs." });
    const dept = await prisma.department.findUnique({ where: { id: req.params.id } });
    if (!dept) return res.status(404).json({ message: "Department not found." });
    const ids = [...new Set(parsed.data.programmeIds)];
    const found = await prisma.programme.count({ where: { id: { in: ids } } });
    if (found !== ids.length)
      return res.status(400).json({ message: "One or more programmes do not exist." });
    await prisma.$transaction([
      prisma.programme.updateMany({
        where: { departmentId: dept.id, id: { notIn: ids } },
        data: { departmentId: null },
      }),
      prisma.programme.updateMany({ where: { id: { in: ids } }, data: { departmentId: dept.id } }),
      prisma.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "DEPARTMENT_PROGRAMMES_SET",
          entityType: "Department",
          entityId: dept.id,
          metadata: { programmeIds: ids } as object,
        },
      }),
    ]);
    res.json({ departmentId: dept.id, programmeIds: ids });
  },
);

export const tasksRouter = Router();

tasksRouter.get("/assigned-to-me", requireAuth, async (req: AuthedRequest, res) => {
  const tasks = await prisma.task.findMany({
    where: { assignedToId: req.user!.id },
    orderBy: { dueDate: "asc" },
  });
  res.json(tasks);
});

const taskSchema = z.object({
  title: z.string().min(2),
  description: z.string().optional(),
  assignedToId: z.string(),
  dueDate: z.string().datetime().optional(),
});

tasksRouter.post(
  "/",
  requireAuth,
  requireRole("PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = taskSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid task." });
    const { dueDate, ...rest } = parsed.data;
    const task = await prisma.task.create({
      data: {
        ...rest,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        createdById: req.user!.id,
      },
    });
    res.status(201).json(task);
  },
);

const statusSchema = z.object({ status: z.enum(["open", "in_progress", "done"]) });

tasksRouter.patch("/:id/status", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid status." });
  // KSEC-007 — the assignee or the person who created the task (or SUPER_ADMIN) may change its status.
  const existing = await prisma.task.findUnique({
    where: { id: req.params.id },
    select: { assignedToId: true, createdById: true },
  });
  const u = req.user!;
  if (
    !existing ||
    (existing.assignedToId !== u.id && existing.createdById !== u.id && u.role !== "SUPER_ADMIN")
  )
    return res.status(404).json({ message: "Task not found.", code: "NOT_FOUND" });
  const task = await prisma.task.update({
    where: { id: req.params.id },
    data: { status: parsed.data.status },
  });
  res.json(task);
});

// ---------------------------------------------------------------------------
// AD007 — staff management: a dedicated view/edit surface over
// StaffProfile, distinct from the generic Users & RBAC page (which only
// manages login/role, not employment details like department, title,
// contract type, hire date).
// ---------------------------------------------------------------------------
export const staffRouter = Router();

staffRouter.get(
  "/",
  requireAuth,
  requireRole("HR_OFFICER", "PRINCIPAL", "ICT_ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const [staff, trainers] = await Promise.all([
      prisma.staffProfile.findMany({
        include: { user: { select: { email: true, role: true, isActive: true } } },
        orderBy: { fullName: "asc" },
      }),
      prisma.trainer.findMany({
        include: { user: { select: { email: true, role: true, isActive: true } } },
        orderBy: { fullName: "asc" },
      }),
    ]);
    res.json(
      await gatedStaffList({ id: req.user!.id, role: req.user!.role }, [
        ...staff.map((profile) => ({ ...profile, profileType: "staff" })),
        ...trainers.map((profile) => ({
          ...profile,
          title: "Trainer",
          contractType: null,
          profileType: "trainer",
        })),
      ]),
    );
  },
);

const staffSchema = z.object({
  userId: z.string(),
  fullName: z.string().min(2),
  department: z.string().optional(),
  title: z.string().optional(),
  nationalIdNo: z.string().optional(),
  hireDate: z.string().datetime().optional(),
  contractType: z.string().optional(),
});

const STAFF_ROLES = [
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "EXTERNAL_EXAMINER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
] as const;
const provisionStaffSchema = z.object({
  email: z
    .string()
    .email()
    .transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1).max(128),
  role: z.enum(STAFF_ROLES),
  fullName: z.string().min(2),
  department: z.string().optional(),
  title: z.string().optional(),
  photoDataUrl: z
    .string()
    .regex(/^data:image\/(?:png|jpeg);base64,/)
    .max(500_000)
    .refine((dataUrl) => {
      const [header, data] = dataUrl.split(",", 2);
      const bytes = Buffer.from(data ?? "", "base64");
      if (header === "data:image/png;base64")
        return (
          bytes.length >= 8 &&
          bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        );
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }, "Photo content must match PNG or JPEG.")
    .optional(),
});

staffRouter.post(
  "/",
  requireAuth,
  requireRole("HR_OFFICER", "PRINCIPAL", "ICT_ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const provisioned = provisionStaffSchema.safeParse(req.body);
    if (provisioned.success) {
      const passwordCheck = validatePassword(provisioned.data.password, {
        email: provisioned.data.email,
        name: provisioned.data.fullName,
      });
      if (!passwordCheck.ok) {
        return res
          .status(400)
          .json({
            message: passwordCheck.problems.join(" "),
            code: "WEAK_PASSWORD",
            issues: passwordCheck.problems,
          });
      }
      if (await prisma.user.findUnique({ where: { email: provisioned.data.email } })) {
        return res.status(409).json({ message: "An account with this email already exists." });
      }
      const created = await prisma
        .$transaction(async (tx) => {
          const number = await tx.idSequence.upsert({
            where: { name: "staff" },
            create: { name: "staff", value: 1 },
            update: { value: { increment: 1 } },
          });
          const staffNumber = `STF-${new Date().getFullYear()}-${String(number.value).padStart(6, "0")}`;
          const user = await tx.user.create({
            data: {
              email: provisioned.data.email,
              passwordHash: await bcrypt.hash(provisioned.data.password, bcryptRounds()),
              role: provisioned.data.role,
              isActive: true,
              mustChangePassword: true,
            },
          });
          const photoUrl = provisioned.data.photoDataUrl;
          const profile =
            provisioned.data.role === "TRAINER"
              ? await tx.trainer.create({
                  data: {
                    userId: user.id,
                    fullName: provisioned.data.fullName,
                    department: provisioned.data.department,
                    photoUrl,
                    staffNumber,
                    qualifications: [],
                  },
                })
              : await tx.staffProfile.create({
                  data: {
                    userId: user.id,
                    fullName: provisioned.data.fullName,
                    department: provisioned.data.department,
                    title: provisioned.data.title,
                    photoUrl,
                    staffNumber,
                  },
                });
          await tx.auditLog.create({
            data: {
              userId: req.user!.id,
              action: "STAFF_ACCOUNT_CREATED",
              entityType: provisioned.data.role === "TRAINER" ? "Trainer" : "StaffProfile",
              entityId: profile.id,
              metadata: { role: provisioned.data.role, staffNumber },
            },
          });
          return {
            userId: user.id,
            profileId: profile.id,
            staffNumber,
            role: user.role,
            email: user.email,
          };
        })
        .catch((error: unknown) => {
          if (error instanceof Error && error.message.includes("Unique constraint")) return null;
          throw error;
        });
      if (!created)
        return res
          .status(409)
          .json({ message: "An account or staff profile with these details already exists." });
      return res.status(201).json({ ...created, emailStatus: "not_configured" });
    }

    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide userId and fullName at minimum." });
    const linkedUser = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
    if (!linkedUser) return res.status(404).json({ message: "No user with that ID." });
    if (["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "TRAINER"].includes(linkedUser.role)) {
      return res
        .status(400)
        .json({
          message:
            "Choose a staff account for this profile, or create a trainer profile through Trainer Management.",
        });
    }
    const number = await prisma.idSequence.upsert({
      where: { name: "staff" },
      create: { name: "staff", value: 1 },
      update: { value: { increment: 1 } },
    });
    const profile = await prisma.staffProfile
      .create({
        data: {
          ...parsed.data,
          staffNumber: `STF-${new Date().getFullYear()}-${String(number.value).padStart(6, "0")}`,
          hireDate: parsed.data.hireDate ? new Date(parsed.data.hireDate) : undefined,
        },
      })
      .catch(() => null);
    if (!profile)
      return res.status(409).json({ message: "A staff profile already exists for that user." });
    res.status(201).json(profile);
  },
);

const staffUpdateSchema = staffSchema.omit({ userId: true }).partial();

staffRouter.patch(
  "/:id",
  requireAuth,
  requireRole("HR_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    await assertBusinessRecordAccess({ id: req.user!.id, role: req.user!.role }, "hr_personnel", {
      write: true,
    }).catch((e) => {
      res.status(e.status ?? 403).json({ message: e.message });
      return null;
    }); // B3 ROOT-026
    if (res.headersSent) return;
    const parsed = staffUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid update." });
    const { hireDate, ...rest } = parsed.data;
    const updated = await prisma.staffProfile.update({
      where: { id: req.params.id },
      data: { ...rest, hireDate: hireDate ? new Date(hireDate) : undefined },
    });
    res.json(updated);
  },
);

// ---------------------------------------------------------------------------
// AD011 — academic calendar: institution-wide dates, readable by anyone
// logged in (students and trainers need to see term/exam dates too),
// writable only by academic leadership.
// ---------------------------------------------------------------------------
export const calendarRouter = Router();

calendarRouter.get("/", requireAuth, async (_req: AuthedRequest, res) => {
  const events = await prisma.academicCalendarEvent.findMany({ orderBy: { startDate: "asc" } });
  res.json(events);
});

const CALENDAR_ROLES = ["REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"] as const;
const calendarEventSchema = z.object({
  title: z.string().trim().min(2).max(200),
  type: z.enum(["term", "holiday", "registration_window", "exam_period", "other"]),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  description: z.string().max(2000).optional(),
});
const endsBeforeStart = (start: Date, end: Date) => end.getTime() < start.getTime();

calendarRouter.post(
  "/",
  requireAuth,
  requireRole(...CALENDAR_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = calendarEventSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide title, type, startDate, and endDate." });
    const startDate = new Date(parsed.data.startDate);
    const endDate = new Date(parsed.data.endDate);
    if (endsBeforeStart(startDate, endDate))
      return res.status(400).json({ message: "The end date cannot be before the start date." });
    const event = await prisma.academicCalendarEvent.create({
      data: { ...parsed.data, startDate, endDate, createdById: req.user!.id },
    });
    res.status(201).json(event);
  },
);

// LMS006 — events can now be corrected and removed (previously create-only).
calendarRouter.patch(
  "/:id",
  requireAuth,
  requireRole(...CALENDAR_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = calendarEventSchema.partial().safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "That is not a valid calendar event change." });
    const existing = await prisma.academicCalendarEvent.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) return res.status(404).json({ message: "Calendar event not found." });
    const { startDate, endDate, ...rest } = parsed.data;
    const nextStart = startDate ? new Date(startDate) : existing.startDate;
    const nextEnd = endDate ? new Date(endDate) : existing.endDate;
    if (endsBeforeStart(nextStart, nextEnd))
      return res.status(400).json({ message: "The end date cannot be before the start date." });
    const updated = await prisma.academicCalendarEvent.update({
      where: { id: existing.id },
      data: { ...rest, startDate: nextStart, endDate: nextEnd },
    });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "CALENDAR_EVENT_UPDATED",
        entityType: "AcademicCalendarEvent",
        entityId: existing.id,
        metadata: {
          before: {
            title: existing.title,
            startDate: existing.startDate,
            endDate: existing.endDate,
          },
          changed: Object.keys(parsed.data),
        } as object,
      },
    });
    res.json(updated);
  },
);

calendarRouter.delete(
  "/:id",
  requireAuth,
  requireRole(...CALENDAR_ROLES),
  async (req: AuthedRequest, res) => {
    const existing = await prisma.academicCalendarEvent.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) return res.status(404).json({ message: "Calendar event not found." });
    await prisma.$transaction([
      prisma.academicCalendarEvent.delete({ where: { id: existing.id } }),
      prisma.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "CALENDAR_EVENT_DELETED",
          entityType: "AcademicCalendarEvent",
          entityId: existing.id,
          metadata: {
            title: existing.title,
            startDate: existing.startDate,
            endDate: existing.endDate,
          } as object,
        },
      }),
    ]);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// AD012 — timetable management: admin CRUD over TimetableEntry. Previously
// this model existed but no route anywhere touched it — trainers and
// students had nothing to actually read a real schedule from.
// ---------------------------------------------------------------------------
export const timetableAdminRouter = Router();

timetableAdminRouter.get(
  "/",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    const entries = await prisma.timetableEntry.findMany({
      include: { course: { select: { title: true } } },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });
    res.json(entries);
  },
);

const timetableEntrySchema = z.object({
  courseId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  mode: z.enum(["live", "recorded_release"]).default("live"),
});

timetableAdminRouter.post(
  "/",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = timetableEntrySchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide courseId, dayOfWeek, startTime, and endTime." });
    if (parsed.data.startTime >= parsed.data.endTime) {
      return res.status(400).json({ message: "Start time must be before end time." });
    }
    const entry = await prisma.timetableEntry.create({ data: parsed.data });
    res.status(201).json(entry);
  },
);

timetableAdminRouter.delete(
  "/:id",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    await prisma.timetableEntry.delete({ where: { id: req.params.id } });
    res.status(204).send();
  },
);

// ---------------------------------------------------------------------------
// AD013/AD015 — communication centre + notification centre. Compose
// (AD013) creates a real Notification row for every real recipient in the
// chosen audience — no placeholder "sent to everyone" claim without
// actually enumerating who "everyone" is. The centre (AD015) is a read
// view over what was actually sent, with real delivery-channel status
// from dispatchNotification rather than an assumed "delivered".
// ---------------------------------------------------------------------------
export const communicationRouter = Router();

const VALID_ROLES = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "STUDENT",
  "APPLICANT",
  "ALUMNUS",
  "EXTERNAL_EXAMINER",
  "EMPLOYER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
] as const;

const broadcastSchema = z.object({
  title: z.string().min(2),
  body: z.string().min(2),
  audience: z.enum(["all_students", "all_trainers", "programme", "role"]),
  programmeId: z.string().optional(),
  role: z.enum(VALID_ROLES).optional(),
});

communicationRouter.post(
  "/broadcast",
  requireAuth,
  requireRole("PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = broadcastSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide title, body, and an audience." });

    let userIds: string[] = [];
    if (parsed.data.audience === "all_students") {
      userIds = (await prisma.student.findMany({ select: { userId: true } })).map((s) => s.userId);
    } else if (parsed.data.audience === "all_trainers") {
      userIds = (
        await prisma.user.findMany({ where: { role: "TRAINER" }, select: { id: true } })
      ).map((u) => u.id);
    } else if (parsed.data.audience === "programme") {
      if (!parsed.data.programmeId)
        return res
          .status(400)
          .json({ message: "programmeId required for a programme-scoped broadcast." });
      userIds = (
        await prisma.student.findMany({
          where: { programmeId: parsed.data.programmeId },
          select: { userId: true },
        })
      ).map((s) => s.userId);
    } else if (parsed.data.audience === "role") {
      if (!parsed.data.role)
        return res.status(400).json({ message: "role required for a role-scoped broadcast." });
      userIds = (
        await prisma.user.findMany({ where: { role: parsed.data.role }, select: { id: true } })
      ).map((u) => u.id);
    }

    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        channel: "in_app",
        title: parsed.data.title,
        body: parsed.data.body,
      })),
    });

    res.status(201).json({ recipientCount: userIds.length });
  },
);

communicationRouter.get(
  "/sent",
  requireAuth,
  requireRole("PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    const recent = await prisma.notification.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    res.json(recent);
  },
);

// ---------------------------------------------------------------------------
// AD028 — permission audit: every user's real, current role. A snapshot
// derived directly from the User table, not a separately maintained
// permissions list that could drift from what's actually enforced.
// ---------------------------------------------------------------------------
export const permissionAuditRouter = Router();

permissionAuditRouter.get(
  "/",
  requireAuth,
  requireRole("SUPER_ADMIN", "AUDITOR"),
  async (_req: AuthedRequest, res) => {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        mfaEnabled: true,
        lastLoginAt: true,
      },
      orderBy: { role: "asc" },
    });
    const byRole = users.reduce<Record<string, number>>((acc, u) => {
      acc[u.role] = (acc[u.role] ?? 0) + 1;
      return acc;
    }, {});
    res.json({ totalUsers: users.length, byRole, users });
  },
);
