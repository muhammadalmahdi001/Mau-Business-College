import {
  academicStatusProblem,
  planEnrolment,
  studentCourseList,
} from "../lib/enrolment-eligibility.js";
import { assessmentVisibleToStudent } from "../lib/grade-visibility.js"; // Batch 76 / A13
import { getGradeBands, getPassMarkPercent } from "../lib/settings.js"; // A13
import { Response, Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { mergeActivity, percent } from "../lib/dashboard-rules.js";
import { lessonProgressFor, programmeProgress } from "../lib/student-course-scope.js";
import { loadStudentCourseScope } from "../lib/student-course-scope-db.js";
import { studentResultView } from "../lib/student-results.js";
import { addPortfolioItem, editPortfolioItem } from "../lib/student-portfolio-db.js";
import { currentVerification } from "../lib/portfolio-review-rules.js";
import { learningHistory } from "../lib/learning-history-service.js";
import { historyCursor, historyKind, historyLimit } from "../lib/learning-history-rules.js";
import { addJournalEntry, editJournalEntry, listJournal } from "../lib/study-journal-db.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { emitPortalEvent } from "../integration/events.js";
import type { Unit } from "@prisma/client";
import {
  calculateTermInvoice,
  creditLoadViolation,
  endOfUtcDate,
  isEightWeekTerm,
} from "../lib/term-registration.js";
import {
  registrationBlock,
  missingPrerequisiteCourses,
  missingCorequisites,
  seatsRemaining,
} from "../lib/course-lifecycle.js";
import {
  activeEnrolmentCount,
  activeEnrolmentCounts,
  completedCourseIds,
} from "../lib/course-ops.js";
import { syncMoodleEnrolment } from "../lib/course-enrolment-sync.js";
import { parseProfilePatch, profileReply } from "../lib/student-profile-rules.js"; // was used but never imported: PATCH /me/profile threw a ReferenceError
import { effectiveRoleNames, getActiveUserRoleGrants } from "../lib/user-role-grants.js";

export const meRouter = Router();

meRouter.get("/access", requireAuth, async (req: AuthedRequest, res) => {
  const primaryRole = req.user!.primaryRole ?? req.user!.role;
  const [grants, screenOverrides] = await Promise.all([
    getActiveUserRoleGrants(req.user!.id),
    prisma.userAccessOverride.findMany({
      where: { userId: req.user!.id, scope: "SCREEN", isAllowed: false },
      select: { scopeKey: true },
    }),
  ]);
  res.json({
    primaryRole,
    roles: effectiveRoleNames(primaryRole, grants),
    grants: grants.map(({ role, expiresAt, screenPaths, apiPermissions }) => ({
      role,
      expiresAt,
      screenPaths,
      apiPermissions,
    })),
    deniedScreens: screenOverrides.map(({ scopeKey }) => scopeKey),
  });
});

// SP002 — personalized welcome, for real, across every portal (student,
// trainer, admin/staff, employer). Every portal page was hardcoding a
// placeholder name ("Silas", "Registrar", "Principal", etc.) in its
// PortalShell userName prop — this is the one real lookup all of them
// now call instead. Resolves whichever profile record actually exists for
// this logged-in user; falls back to email if none does (e.g. a role with
// no dedicated profile table yet).
meRouter.get("/whoami", requireAuth, async (req: AuthedRequest, res) => {
  const { id, role } = req.user!;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { email: true, department: { select: { name: true } } },
  });
  const department = user?.department?.name ?? null;

  const student = await prisma.student.findUnique({ where: { userId: id } });
  if (student) return res.json({ name: student.fullName, role, department });

  const trainer = await prisma.trainer.findUnique({ where: { userId: id } });
  if (trainer) return res.json({ name: trainer.fullName, role, department: trainer.department ?? department });

  const staff = await prisma.staffProfile.findUnique({ where: { userId: id } });
  if (staff) return res.json({ name: staff.fullName, role, department: staff.department ?? department });

  const employer = await prisma.employerProfile.findUnique({
    where: { userId: id },
    include: { employer: true },
  });
  if (employer) return res.json({ name: employer.employer.name, role, department });

  res.json({ name: user?.email ?? "User", role, department });
});

// SP008 — student profile (self-service view/edit of the editable fields).
meRouter.get("/profile", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: { programme: true, user: { select: { email: true, phone: true } } },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  res.json(student);
});

// A15 (SEC011/SEC050): validated by lib/student-profile-rules.ts — bounded text, phone shape, PNG/JPEG/WebP photo only —
// and the reply no longer echoes the whole Student row (admission numbers, programme ids, status flags).
meRouter.patch("/profile", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = parseProfilePatch(req.body);
  if (!parsed.ok) return res.status(400).json({ message: parsed.message, code: "BAD_REQUEST" });

  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const updated = await prisma.student.update({
    where: { id: student.id },
    data: parsed.data,
  });
  await prisma.auditLog
    .create({
      data: {
        userId: req.user!.id,
        action: "PROFILE_UPDATED",
        entityType: "Student",
        entityId: student.id,
        metadata: { fields: Object.keys(parsed.data) },
      },
    })
    .catch(() => undefined);
  res.json(profileReply(updated));
});

// SP040 — self-service graduation dashboard. Reuses the same live-computed
// checks as the registrar's audit (backend/src/routes/graduation.ts) so the
// student and the registrar are always looking at identical numbers.
meRouter.get("/graduation-status", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      programme: { include: { units: true } },
      enrollments: true,
      feeInvoices: true,
      attachments: true,
      integrityCases: true,
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const requiredUnitCount = student.programme.units.length;
  const completedUnits = student.enrollments.filter((e) => e.status === "completed").length;
  const academicClearance = completedUnits >= requiredUnitCount;

  const feeBalance = student.feeInvoices.reduce(
    (sum, inv) => sum + Number(inv.amountDue) - Number(inv.amountPaid),
    0,
  );
  const financeClearance = feeBalance <= 0;

  const attachmentClearance =
    !student.programme.requiresAttachment ||
    student.attachments.some((a) => a.status === "completed");

  const disciplinaryClearance = !student.integrityCases.some((c) => c.status === "upheld");

  const eligible =
    academicClearance && financeClearance && attachmentClearance && disciplinaryClearance;

  res.json({
    eligible,
    checks: {
      academicClearance: { met: academicClearance, completedUnits, requiredUnitCount },
      financeClearance: { met: financeClearance, feeBalance },
      attachmentClearance: {
        met: attachmentClearance,
        required: student.programme.requiresAttachment,
      },
      disciplinaryClearance: { met: disciplinaryClearance },
    },
  });
});

// SP036/FN019 — financial clearance as its own standalone badge, distinct
// from the graduation audit above (which only surfaces fee balance as one
// of four graduation gates). A student can ask "am I clear on fees right
// now" at any point in their programme, not only when checking graduation
// eligibility. Clear means both a non-positive fee balance AND no active
// financial hold — matches the same computation the finance-office view
// uses (backend/src/routes/finance.ts GET /clearance/:studentId) so the two
// can never disagree.
meRouter.get("/financial-clearance", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const invoices = await prisma.invoice.findMany({ where: { studentId: student.id } });
  const feeBalance = invoices.reduce(
    (sum, inv) => sum + Number(inv.amountDue) - Number(inv.amountPaid),
    0,
  );
  const activeHold = await prisma.financialHold.findFirst({
    where: { studentId: student.id, releasedAt: null },
    orderBy: { placedAt: "desc" },
  });
  const feeClearance = feeBalance <= 0;

  res.json({
    clear: feeClearance && !activeHold,
    feeBalance,
    feeClearance,
    activeHold: activeHold ? { reason: activeHold.reason, placedAt: activeHold.placedAt } : null,
  });
});

// SP035 — digital receipts: every completed payment against the student's
// own invoices, with enough detail to stand in as a receipt.
meRouter.get("/receipts", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const payments = await prisma.payment.findMany({
    where: { invoice: { studentId: student.id } },
    include: { invoice: true },
    orderBy: { paidAt: "desc" },
  });
  res.json(payments);
});

// SP011 — enrollment history: every unit the student has ever been
// enrolled in, across all semesters, not just the current one.
meRouter.get("/enrollments", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: student.id },
    include: { unit: true },
    orderBy: { createdAt: "desc" },
  });
  res.json(enrollments);
});

const registrationLabel = (term: { academicYear: string; semesterNumber: number }) =>
  `${term.academicYear} Term ${term.semesterNumber}`;

// SP012/RG005 — term-aware self-service registration. A student chooses a
// batch of courses/standalone units so the 8-credit minimum can be checked
// against the complete workload, not one request at a time.
meRouter.get("/term-registration", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const now = new Date();
  const term = await prisma.semesterConfig.findFirst({
    where: { programmeId: student.programmeId, isActive: true },
    include: { programme: { select: { name: true } } },
    orderBy: { startDate: "desc" },
  });
  if (!term)
    return res.json({
      term: null,
      courses: [],
      standaloneUnits: [],
      enrolled: [],
      canRegister: false,
      blockReason: "No active term has been configured for your programme.",
    });

  const label = registrationLabel(term);
  const isOpen = term.registrationOpen <= now && endOfUtcDate(term.registrationClose) >= now;
  const dateValid = isEightWeekTerm(term.startDate, term.endDate);
  const entries = await prisma.courseCatalogueEntry.findMany({
    where: {
      isVisible: true,
      course: {
        publishedAt: { not: null },
        archivedAt: null,
        isTemplate: false,
        unit: { programmeId: student.programmeId },
      },
    },
    include: {
      course: {
        include: { unit: true, trainer: true },
      },
    },
    orderBy: { course: { title: "asc" } },
  });
  const seatCounts = await activeEnrolmentCounts(entries.map((entry) => entry.course));
  const registered = await prisma.enrollment.findMany({
    where: { studentId: student.id, semester: label, status: { not: "withdrawn" } },
    include: { unit: true, course: { include: { catalogueEntry: true } } },
  });
  const enrolledUnitIds = new Set(registered.map((enrollment) => enrollment.unitId));
  const visibleUnitIds = new Set(entries.map((entry) => entry.course.unitId));
  const units = await prisma.unit.findMany({
    where: {
      programmeId: student.programmeId,
      courses: { none: { catalogueEntry: { isVisible: true }, publishedAt: { not: null } } },
    },
    orderBy: [{ semester: "asc" }, { code: "asc" }],
  });
  const priorTerms = await prisma.semesterConfig.findMany({
    where: { programmeId: student.programmeId, endDate: { lt: now } },
    select: { id: true, endDate: true },
  });
  const finishedPriorTerms = priorTerms.filter((previous) => endOfUtcDate(previous.endDate) < now);
  const priorInvoices = finishedPriorTerms.length
    ? await prisma.invoice.findMany({
        where: {
          studentId: student.id,
          termConfigId: { in: finishedPriorTerms.map((previous) => previous.id) },
        },
        select: { semester: true, amountDue: true, amountPaid: true },
      })
    : [];
  const outstandingPriorInvoice = priorInvoices.find(
    (invoice) => Number(invoice.amountDue) > Number(invoice.amountPaid),
  );
  const termInvoice = await prisma.invoice.findUnique({
    where: { studentId_termConfigId: { studentId: student.id, termConfigId: term.id } },
    include: { lineItems: true },
  });
  const currentCredits = registered.reduce(
    (sum, enrollment) =>
      sum +
      (enrollment.creditsAtRegistration ??
        enrollment.course?.catalogueEntry?.credits ??
        enrollment.unit.creditHours),
    0,
  );
  const industrialItems = await prisma.feeStructureItem.findMany({
    where: {
      programmeId: student.programmeId,
      semester: term.semesterNumber,
      item: { contains: "industrial", mode: "insensitive" },
    },
    select: { item: true, amount: true },
  });
  const previousLines = termInvoice?.lineItems ?? [];
  const industrialFee = previousLines.some((line) => line.category === "INDUSTRIAL")
    ? previousLines
        .filter((line) => line.category === "INDUSTRIAL")
        .reduce((sum, line) => sum + Number(line.amount), 0)
    : industrialItems.reduce((sum, item) => sum + Number(item.amount), 0);
  const adminFee =
    previousLines.find((line) => line.category === "ADMIN_FEE")?.amount ?? term.adminFee;
  const creditRate =
    previousLines.find((line) => line.category === "TUITION")?.unitPrice ?? term.creditRate;

  res.json({
    term: {
      id: term.id,
      label,
      programmeName: term.programme.name,
      startDate: term.startDate,
      endDate: term.endDate,
      registrationClose: term.registrationClose,
      termWeeks: term.termWeeks,
      minimumCredits: 8,
      maxCredits: term.maxCreditsPerTerm,
      creditRate: Number(creditRate),
      adminFee: Number(adminFee),
      industrialFee,
    },
    courses: entries.map((entry) => ({
      courseId: entry.courseId,
      unitId: entry.course.unitId,
      title: entry.course.title,
      unitCode: entry.course.unit.code,
      unitTitle: entry.course.unit.title,
      credits: entry.credits ?? entry.course.unit.creditHours,
      trainerName: entry.course.trainer?.fullName ?? "Unassigned",
      prerequisiteUnitIds: entry.course.unit.prerequisiteUnitIds,
      alreadyRegistered: enrolledUnitIds.has(entry.course.unitId),
      // A5 — what the student needs to know before choosing (CRS012/013/014/019/020/021/030)
      prerequisiteCourseIds: entry.prerequisites,
      corequisiteCourseIds: entry.course.corequisiteCourseIds,
      deliveryMode: entry.course.deliveryMode,
      workloadHours: entry.course.workloadHours,
      language: entry.course.language,
      startDate: entry.course.startDate,
      endDate: entry.course.endDate,
      enrolmentOpensAt: entry.course.enrolmentOpensAt,
      enrolmentClosesAt: entry.course.enrolmentClosesAt,
      capacity: entry.course.capacity,
      seatsRemaining: seatsRemaining(entry.course.capacity, seatCounts.get(entry.courseId) ?? 0),
      unavailableReason:
        registrationBlock(entry.course, now, seatCounts.get(entry.courseId) ?? 0)?.message ?? null,
    })),
    standaloneUnits: units
      .filter((unit) => !visibleUnitIds.has(unit.id))
      .map((unit) => ({
        unitId: unit.id,
        title: unit.title,
        code: unit.code,
        credits: unit.creditHours,
        prerequisiteUnitIds: unit.prerequisiteUnitIds,
        alreadyRegistered: enrolledUnitIds.has(unit.id),
      })),
    enrolled: registered.map((enrollment) => ({
      unitId: enrollment.unitId,
      courseId: enrollment.courseId,
      title: enrollment.course?.title ?? enrollment.unit.title,
      code: enrollment.unit.code,
      credits: enrollment.course?.catalogueEntry?.credits ?? enrollment.unit.creditHours,
    })),
    currentCredits,
    canRegister: isOpen && dateValid && !outstandingPriorInvoice,
    blockReason: outstandingPriorInvoice
      ? `Settle the outstanding invoice for ${outstandingPriorInvoice.semester} before registering for this new term.`
      : !dateValid
        ? "This term is not configured for exactly 8 weeks. Ask the registrar to correct the term dates."
        : !isOpen
          ? "Registration is not currently open for this term."
          : null,
    invoice: termInvoice,
  });
});

const registerBatchSchema = z
  .object({
    termConfigId: z.string().min(1),
    selections: z
      .array(
        z.object({
          unitId: z.string().min(1),
          courseId: z.string().min(1).optional(),
        }),
      )
      .min(1)
      .max(36),
  })
  .refine(
    (value) =>
      new Set(value.selections.map((selection) => selection.unitId)).size ===
      value.selections.length,
    {
      message: "Select each unit only once.",
    },
  );

class CourseBlockedError extends Error {}

const registerUnitsHandler = async (req: AuthedRequest, res: Response) => {
  const parsed = registerBatchSchema.safeParse(req.body);
  if (!parsed.success)
    return res
      .status(400)
      .json({ message: "Choose one or more distinct courses or units to register." });

  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const term = await prisma.semesterConfig.findUnique({ where: { id: parsed.data.termConfigId } });
  if (!term || term.programmeId !== student.programmeId || !term.isActive) {
    return res.status(409).json({ message: "The selected term is not active for your programme." });
  }
  const now = new Date();
  if (!isEightWeekTerm(term.startDate, term.endDate)) {
    return res
      .status(409)
      .json({
        message:
          "This term is not configured for exactly 8 weeks. Ask the registrar to correct the term dates.",
      });
  }
  if (term.registrationOpen > now || endOfUtcDate(term.registrationClose) < now) {
    return res.status(409).json({ message: "Registration is not currently open for this term." });
  }

  const priorTerms = await prisma.semesterConfig.findMany({
    where: { programmeId: student.programmeId, endDate: { lt: now } },
    select: { id: true, endDate: true },
  });
  const finishedPriorTerms = priorTerms.filter((previous) => endOfUtcDate(previous.endDate) < now);
  const priorInvoices = finishedPriorTerms.length
    ? await prisma.invoice.findMany({
        where: {
          studentId: student.id,
          termConfigId: { in: finishedPriorTerms.map((previous) => previous.id) },
        },
        select: { semester: true, amountDue: true, amountPaid: true },
      })
    : [];
  const outstandingPriorInvoice = priorInvoices.find(
    (invoice) => Number(invoice.amountDue) > Number(invoice.amountPaid),
  );
  if (outstandingPriorInvoice) {
    return res
      .status(409)
      .json({
        message: `Settle the outstanding invoice for ${outstandingPriorInvoice.semester} before registering for this new term.`,
      });
  }

  const label = registrationLabel(term);
  const selections: Array<{ unit: Unit; courseId: string | null; credits: number }> = [];
  for (const selection of parsed.data.selections) {
    const unit = await prisma.unit.findUnique({ where: { id: selection.unitId } });
    if (!unit || unit.programmeId !== student.programmeId) {
      return res.status(400).json({ message: "A selected unit isn't part of your programme." });
    }
    let courseId: string | null = null;
    let credits = unit.creditHours;
    if (selection.courseId) {
      const course = await prisma.course.findUnique({
        where: { id: selection.courseId },
        include: { catalogueEntry: true },
      });
      if (
        !course ||
        !course.publishedAt ||
        course.unitId !== unit.id ||
        !course.catalogueEntry?.isVisible
      ) {
        return res
          .status(400)
          .json({ message: "A selected course is not available in your programme catalogue." });
      }
      // A5 (CRS019/020/021/025/003): archived, template, not-yet-open, closed, ended and full courses refuse registration.
      const block = registrationBlock(
        course,
        now,
        await activeEnrolmentCount(course.id, course.unitId),
      );
      if (block)
        return res
          .status(409)
          .json({ message: `${course.title}: ${block.message}`, code: block.code });
      // A5 (CRS011/043): catalogue prerequisites are enforced, not just displayed.
      const missingCourses = missingPrerequisiteCourses(
        course.catalogueEntry.prerequisites,
        await completedCourseIds(student.id, course.catalogueEntry.prerequisites),
      );
      if (missingCourses.length) {
        const titles = await prisma.course.findMany({
          where: { id: { in: missingCourses } },
          select: { title: true },
        });
        return res
          .status(409)
          .json({
            message: `Complete ${titles.map((t) => t.title).join(", ")} before registering for ${course.title}.`,
            code: "PREREQUISITE_COURSE",
          });
      }
      courseId = course.id;
      credits = course.catalogueEntry.credits ?? unit.creditHours;
    }
    if (unit.prerequisiteUnitIds.length) {
      const completed = await prisma.enrollment.findMany({
        where: {
          studentId: student.id,
          unitId: { in: unit.prerequisiteUnitIds },
          status: "completed",
        },
        select: { unitId: true },
      });
      const completedIds = new Set(completed.map((enrollment) => enrollment.unitId));
      const missingIds = unit.prerequisiteUnitIds.filter((id) => !completedIds.has(id));
      if (missingIds.length) {
        const missing = await prisma.unit.findMany({
          where: { id: { in: missingIds } },
          select: { code: true, title: true },
        });
        return res.status(409).json({
          message: `Complete ${missing.map((item) => `${item.code} (${item.title})`).join(", ")} before registering for this unit.`,
        });
      }
    }
    selections.push({ unit, courseId, credits });
  }

  // A6b (ENR): suspended/excluded/etc. students cannot register, and a unit already completed or running in another term is refused.
  const statusIssue = academicStatusProblem(student.academicStatus);
  if (statusIssue)
    return res
      .status(409)
      .json({
        message: statusIssue.replace("This student", "Your record shows you"),
        code: "ACADEMIC_STATUS",
      });
  const history = await prisma.enrollment.findMany({
    where: { studentId: student.id, unitId: { in: selections.map((x) => x.unit.id) } },
    select: { id: true, unitId: true, courseId: true, semester: true, status: true },
  });
  const withdrawnSameTerm = new Map<string, string>();
  for (const selection of selections) {
    const plan = planEnrolment(
      history.filter((h) => h.unitId === selection.unit.id),
      label,
    );
    if (plan.action === "refuse")
      return res
        .status(409)
        .json({
          message: `${selection.unit.code}: ${plan.message.replace("Student is", "You are").replace("Student has", "You have")}`,
          code: plan.code,
        });
    if (plan.action === "reactivate") withdrawnSameTerm.set(selection.unit.id, plan.enrolmentId);
  }
  const existing = await prisma.enrollment.findMany({
    where: { studentId: student.id, semester: label, status: { not: "withdrawn" } },
    include: { unit: true, course: { include: { catalogueEntry: true } } },
  });
  const existingUnitIds = new Set(existing.map((enrollment) => enrollment.unitId));
  if (selections.some((selection) => existingUnitIds.has(selection.unit.id))) {
    return res
      .status(409)
      .json({ message: "One or more selected units are already registered for this term." });
  }
  // A5 (CRS012): a co-requisite must be in this same registration or already held this term.
  {
    const selectedCourseIds = selections.map((x) => x.courseId).filter((x): x is string => !!x);
    const held = existing.map((e) => e.courseId).filter((x): x is string => !!x);
    const withCoreqs = await prisma.course.findMany({
      where: { id: { in: selectedCourseIds } },
      select: { title: true, corequisiteCourseIds: true },
    });
    for (const c of withCoreqs) {
      const missing = missingCorequisites(c.corequisiteCourseIds, selectedCourseIds, held);
      if (missing.length) {
        const titles = await prisma.course.findMany({
          where: { id: { in: missing } },
          select: { title: true },
        });
        return res
          .status(409)
          .json({
            message: `${c.title} must be taken together with ${titles.map((t) => t.title).join(", ")}.`,
            code: "COREQUISITE",
          });
      }
    }
  }
  const currentCredits = existing.reduce(
    (sum, enrollment) =>
      sum +
      (enrollment.creditsAtRegistration ??
        enrollment.course?.catalogueEntry?.credits ??
        enrollment.unit.creditHours),
    0,
  );
  const requestedCredits = selections.reduce((sum, selection) => sum + selection.credits, 0);
  const totalCredits = currentCredits + requestedCredits;
  const creditViolation = creditLoadViolation(totalCredits, term.maxCreditsPerTerm);
  if (creditViolation === "minimum") {
    return res
      .status(400)
      .json({
        message: `Register at least 8 credits per term. Your selection totals ${totalCredits} credits.`,
      });
  }
  if (creditViolation === "maximum") {
    return res
      .status(400)
      .json({
        message: `Your total would be ${totalCredits} credits, above this term's ${term.maxCreditsPerTerm}-credit limit.`,
      });
  }

  const previousInvoice = await prisma.invoice.findUnique({
    where: { studentId_termConfigId: { studentId: student.id, termConfigId: term.id } },
    include: { lineItems: true },
  });
  const previousLines = previousInvoice?.lineItems ?? [];
  const industrialItems = previousLines.some((line) => line.category === "INDUSTRIAL")
    ? previousLines
        .filter((line) => line.category === "INDUSTRIAL")
        .map((line) => ({ item: line.description, amount: line.amount }))
    : await prisma.feeStructureItem.findMany({
        where: {
          programmeId: student.programmeId,
          semester: term.semesterNumber,
          item: { contains: "industrial", mode: "insensitive" },
        },
        select: { item: true, amount: true },
      });
  const industrialFee = industrialItems.reduce((sum, item) => sum + Number(item.amount), 0);
  const adminFee = Number(
    previousLines.find((line) => line.category === "ADMIN_FEE")?.amount ?? term.adminFee,
  );
  const creditRate = Number(
    previousLines.find((line) => line.category === "TUITION")?.unitPrice ?? term.creditRate,
  );
  const feeTotals = calculateTermInvoice(totalCredits, creditRate, adminFee, industrialFee);
  const feeTotal = feeTotals.total;
  const transactionResult = await prisma
    .$transaction(
      async (tx) => {
        const created = [];
        for (const selection of selections) {
          if (selection.courseId) {
            // A5 (CRS019): re-check the seat inside the serializable transaction so two simultaneous registrations cannot overfill a course.
            const row = await tx.course.findUnique({
              where: { id: selection.courseId },
              select: { capacity: true, title: true, archivedAt: true },
            });
            if (row?.archivedAt)
              throw new CourseBlockedError(
                `${row.title}: this course is archived and no longer accepts registrations.`,
              );
            if (
              row?.capacity != null &&
              (await activeEnrolmentCount(selection.courseId, selection.unit.id, tx)) >=
                row.capacity
            ) {
              throw new CourseBlockedError(`${row.title}: this course is full.`);
            }
          }
          // A6b (ENR): a withdrawn row for this term still owns the [student, unit, semester] key, so bring it back instead of creating a second one.
          const revive = withdrawnSameTerm.get(selection.unit.id);
          const enrollment = revive
            ? await tx.enrollment.update({
                where: { id: revive },
                data: {
                  status: "in_progress",
                  courseId: selection.courseId,
                  creditsAtRegistration: selection.credits,
                },
              })
            : await tx.enrollment.create({
                data: {
                  studentId: student.id,
                  unitId: selection.unit.id,
                  courseId: selection.courseId,
                  creditsAtRegistration: selection.credits,
                  semester: label,
                },
              });
          created.push({ enrollment, unit: selection.unit });
        }

        const invoice = await tx.invoice.findUnique({
          where: { studentId_termConfigId: { studentId: student.id, termConfigId: term.id } },
        });
        const amountDue = Math.max(feeTotal, invoice ? Number(invoice.amountPaid) : 0);
        const amountPaid = invoice ? Number(invoice.amountPaid) : 0;
        const status = amountPaid >= amountDue ? "paid" : amountPaid > 0 ? "partial" : "unpaid";
        const savedInvoice = invoice
          ? await tx.invoice.update({
              where: { id: invoice.id },
              data: { amountDue, status },
            })
          : await tx.invoice.create({
              data: {
                studentId: student.id,
                termConfigId: term.id,
                semester: label,
                amountDue: feeTotal,
                amountPaid: 0,
                dueDate: term.startDate,
                status: "unpaid",
              },
            });
        const termEnrollments = await tx.enrollment.findMany({
          where: { studentId: student.id, semester: label, status: "in_progress" },
          include: { unit: true, course: { include: { catalogueEntry: true } } },
        });
        const lineItems = termEnrollments.map((enrollment) => {
          const credits =
            enrollment.creditsAtRegistration ??
            enrollment.course?.catalogueEntry?.credits ??
            enrollment.unit.creditHours;
          return {
            description: `Tuition - ${enrollment.unit.code}: ${enrollment.course?.title ?? enrollment.unit.title}`,
            category: "TUITION",
            quantity: credits,
            unitPrice: creditRate,
            amount: credits * creditRate,
          };
        });
        lineItems.push({
          description: "Term administration fee",
          category: "ADMIN_FEE",
          quantity: 1,
          unitPrice: adminFee,
          amount: adminFee,
        });
        for (const item of industrialItems) {
          lineItems.push({
            description: item.item,
            category: "INDUSTRIAL",
            quantity: 1,
            unitPrice: Number(item.amount),
            amount: Number(item.amount),
          });
        }
        await tx.invoiceLineItem.deleteMany({ where: { invoiceId: savedInvoice.id } });
        for (const item of lineItems) {
          await tx.invoiceLineItem.create({ data: { ...item, invoiceId: savedInvoice.id } });
        }
        return {
          created,
          invoice: await tx.invoice.findUniqueOrThrow({
            where: { id: savedInvoice.id },
            include: { lineItems: true },
          }),
        };
      },
      { isolationLevel: "Serializable" },
    )
    .catch((error: unknown) => {
      if (error instanceof CourseBlockedError) return error;
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "P2002" || error.code === "P2034")
      )
        return null;
      throw error;
    });
  if (transactionResult instanceof CourseBlockedError)
    return res.status(409).json({ message: transactionResult.message, code: "COURSE_UNAVAILABLE" });
  if (!transactionResult)
    return res
      .status(409)
      .json({ message: "Your registration changed while saving. Refresh the page and try again." });

  for (const { enrollment, unit } of transactionResult.created) {
    // A5 (CRS044): a registration in a Moodle-delivered course reaches Moodle straight away (best effort; the course's sync action repairs failures).
    if (enrollment.courseId) await syncMoodleEnrolment(enrollment.id, "enrol");
    if (unit.vblEnabled) {
      emitPortalEvent({
        eventType: "enrollment.created",
        entityType: "Enrollment",
        entityId: enrollment.id,
        payload: {
          portalStudentId: student.id,
          registrationNumber: student.studentNumber,
          unitId: unit.id,
          unitCode: unit.code,
          semester: enrollment.semester,
        },
      }).catch((err) => console.error("Failed to queue enrollment.created for VBL sync", err));
    }
  }
  res.status(201).json({
    enrollments: transactionResult.created.map(({ enrollment }) => enrollment),
    invoice: transactionResult.invoice,
    feeBreakdown: {
      tuition: feeTotals.tuition,
      adminFee: Number(term.adminFee),
      industrialFee,
      total: feeTotal,
      credits: totalCredits,
      creditRate,
    },
  });
};

meRouter.post("/register-units", requireAuth, registerUnitsHandler);
meRouter.post("/register-unit", requireAuth, registerUnitsHandler);

// EX027 companion — only published results are visible to the student,
// even though the score exists in the DB as soon as a trainer grades it.
meRouter.get("/results", requireAuth, async (req: AuthedRequest, res) => {
  const submissions = await prisma.submission.findMany({
    where: {
      studentUserId: req.user!.id,
      assessment: { resultsPublished: true },
    },
    include: { assessment: true },
    orderBy: { submittedAt: "desc" },
  });
  // Batch 76 — a quiz's own visibility settings (never / after it closes) still apply
  // here, so this list can't show a score the Assessment Centre is hiding.
  const now = new Date();
  // A9 (STU024): explicit projection (lib/student-results.ts) - staff-only fields never reach the student.
  // A13: the same visibility rule as the gradebook (assessmentVisibleToStudent), plus percentage, letter, pass/fail and rubric breakdown.
  const ctx = { passMark: await getPassMarkPercent(), bands: await getGradeBands() };
  res.json(
    submissions
      .filter((s) => !s.assessment || assessmentVisibleToStudent(s.assessment, now))
      .map((s) => studentResultView(s as never, ctx)),
  );
});

// A24 (STU009, ANA041) — the student's own learning timeline. No marks here: scores stay behind /results.
meRouter.get("/learning-history", requireAuth, async (req: AuthedRequest, res) => {
  const out = await learningHistory(req.user!, {
    kind: historyKind(req.query.kind),
    before: historyCursor(req.query.before),
    limit: historyLimit(req.query.limit),
  });
  if (!out) return res.status(404).json({ message: "No student record for this account." });
  res.json(out);
});

// SP001–SP006 dashboard — real aggregate numbers instead of the illustrative
// static content the dashboard page used to render.
// SP003 (academic progress tracker) and SP006 (upcoming deadlines) were
// still 🟡 PARTIAL — /me/dashboard already had real units/fees/notifications
// but never computed a real completion percentage or looked at any
// Assignment/Assessment due date. Both are now real, computed from the
// student's actual enrollments — nothing invented or illustrative.
meRouter.get("/dashboard", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      programme: { include: { units: true } },
      enrollments: { include: { unit: true } },
      feeInvoices: true,
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const activeEnrollments = student.enrollments.filter((e) => e.status === "in_progress");
  const totalUnitsInProgramme = student.programme.units.length;
  // SP003 — real progress percentage: completed units / total units required
  // by the programme. Guards against a zero-unit programme rather than
  // dividing by zero.
  const unitProgress = programmeProgress(
    student.programme.units.map((u) => u.id),
    student.enrollments.filter((e) => e.status === "completed").map((e) => e.unitId),
  );
  const progressPercent = unitProgress.percent;

  const feeBalance = student.feeInvoices.reduce(
    (sum, inv) => sum + Number(inv.amountDue) - Number(inv.amountPaid),
    0,
  );

  const notifications = await prisma.notification.findMany({
    where: { userId: req.user!.id, readAt: null },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  // SP005 — real "current semester" view: the programme's actual active
  // SemesterConfig (registrar-set dates, registration window, assessment
  // window), not the bare `semester` string an Enrollment happens to carry.
  // Falls back to the most recent configured semester if none is flagged
  // active yet, so the widget still shows real dates rather than nothing.
  const activeSemesterConfig = await prisma.semesterConfig.findFirst({
    where: { programmeId: student.programmeId, isActive: true },
  });
  const semesterConfig =
    activeSemesterConfig ??
    (await prisma.semesterConfig.findFirst({
      where: { programmeId: student.programmeId },
      orderBy: [{ academicYear: "desc" }, { semesterNumber: "desc" }],
    }));

  let currentSemester: unknown = null;
  if (semesterConfig) {
    const nowTime = Date.now();
    currentSemester = {
      id: semesterConfig.id,
      semesterNumber: semesterConfig.semesterNumber,
      academicYear: semesterConfig.academicYear,
      startDate: semesterConfig.startDate,
      endDate: semesterConfig.endDate,
      registrationOpen: semesterConfig.registrationOpen,
      registrationClose: semesterConfig.registrationClose,
      assessmentStart: semesterConfig.assessmentStart,
      assessmentEnd: semesterConfig.assessmentEnd,
      resultsDueDate: semesterConfig.resultsDueDate,
      isActive: semesterConfig.isActive,
      isRegistrationOpen:
        nowTime >= semesterConfig.registrationOpen.getTime() &&
        nowTime <= semesterConfig.registrationClose.getTime(),
      isAssessmentPeriod:
        nowTime >= semesterConfig.assessmentStart.getTime() &&
        nowTime <= semesterConfig.assessmentEnd.getTime(),
      daysRemaining: Math.ceil(
        (semesterConfig.endDate.getTime() - nowTime) / (1000 * 60 * 60 * 24),
      ),
    };
  }

  // SP006 — real upcoming deadlines: assignments due (with no submission
  // from this student yet) and scheduled assessments, for units the
  // student is actively enrolled in, ordered soonest-first. Nothing
  // static — every date and title comes from the actual Assignment /
  // Assessment rows for this student's real courses.
  const now = new Date();
  let upcomingDeadlines: { type: string; title: string; dueAt: Date; courseTitle: string }[] = [];

  const liveCourses = await loadStudentCourseScope(student.id, { liveOnly: true });
  const deadlineCourseIds = liveCourses.map((c) => c.courseId);
  if (deadlineCourseIds.length > 0) {
    const courses = await prisma.course.findMany({
      where: { id: { in: deadlineCourseIds } },
      include: {
        // A4 (DASH013/014): only published, released assignments and non-draft assessments; an unsubmitted draft is not "submitted".
        assignments: {
          where: {
            dueAt: { gte: now },
            status: "PUBLISHED",
            OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
          },
          include: { submissions: { where: { studentUserId: student.userId, isDraft: false } } },
        },
        assessments: { where: { scheduledAt: { gte: now }, isDraft: false } },
      },
    });

    for (const course of courses) {
      for (const a of course.assignments) {
        if (a.submissions.length === 0) {
          upcomingDeadlines.push({
            type: "assignment",
            title: a.title,
            dueAt: a.dueAt,
            courseTitle: course.title,
          });
        }
      }
      for (const a of course.assessments) {
        if (a.scheduledAt) {
          upcomingDeadlines.push({
            type: a.type,
            title: a.title,
            dueAt: a.scheduledAt,
            courseTitle: course.title,
          });
        }
      }
    }
    upcomingDeadlines.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    upcomingDeadlines = upcomingDeadlines.slice(0, 5);
  }

  // A9 (STU001/008): the same course set the "My courses" picker shows (published, non-archived, non-template, course-level
  // enrolments honoured), so the dashboard never lists a course the student cannot open.
  const courseRows = liveCourses.map((c) => ({ id: c.courseId, title: c.title }));
  const lessons = courseRows.length
    ? await prisma.lesson.findMany({
        where: { isPublished: true, module: { courseId: { in: courseRows.map((c) => c.id) } } },
        select: { id: true, module: { select: { courseId: true } } },
      })
    : [];
  const doneRows = lessons.length
    ? await prisma.lessonProgress.findMany({
        where: { studentId: student.id, lessonId: { in: lessons.map((l) => l.id) } },
        select: { lessonId: true },
      })
    : [];
  const courseProgress = lessonProgressFor(
    liveCourses,
    lessons.map((l) => ({ id: l.id, courseId: l.module.courseId })),
    doneRows.map((d) => d.lessonId),
  );
  const unreadCount = await prisma.notification.count({
    where: { userId: req.user!.id, readAt: null },
  });

  // A4 (DASH022): recent activity timeline from real rows (submissions, grades, lesson completions).
  const [subs, graded, completions] = await Promise.all([
    prisma.submission.findMany({
      where: { studentUserId: student.userId, isDraft: false },
      orderBy: { submittedAt: "desc" },
      take: 8,
      select: {
        submittedAt: true,
        assignment: { select: { title: true } },
        assessment: { select: { title: true } },
      },
    }),
    prisma.submission.findMany({
      where: { studentUserId: student.userId, gradedAt: { not: null } },
      orderBy: { gradedAt: "desc" },
      take: 8,
      select: {
        gradedAt: true,
        assignment: { select: { title: true } },
        assessment: { select: { title: true } },
      },
    }),
    prisma.lessonProgress.findMany({
      where: { studentId: student.id },
      orderBy: { completedAt: "desc" },
      take: 8,
      select: { completedAt: true, lesson: { select: { title: true } } },
    }),
  ]);
  const recentActivity = mergeActivity([
    subs.map((x) => ({
      type: "submitted" as const,
      title: x.assignment?.title ?? x.assessment?.title ?? "Submission",
      at: x.submittedAt,
    })),
    graded.map((x) => ({
      type: "graded" as const,
      title: x.assignment?.title ?? x.assessment?.title ?? "Submission",
      at: x.gradedAt!,
    })),
    completions.map((x) => ({
      type: "lesson_completed" as const,
      title: x.lesson.title,
      at: x.completedAt,
    })),
  ]);

  res.json({
    courseProgress,
    unreadCount,
    recentActivity,
    programme: student.programme.name,
    activeUnits: activeEnrollments.map((e) => ({
      unitId: e.unitId,
      title: e.unit.title,
      semester: e.semester,
    })),
    completedUnitsCount: unitProgress.completed,
    totalUnitsInProgramme,
    progressPercent,
    feeBalance,
    unreadNotifications: notifications,
    upcomingDeadlines,
    currentSemester,
  });
});

// Real course list for "My Courses" — resolves the student's active
// enrollments to actual Course records via their Unit.
// A6b (ENR021): live and finished (revisitable) enrolments, never withdrawn, archived or template courses; one row per course.
meRouter.get("/courses", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      enrollments: {
        where: { status: { not: "withdrawn" } },
        include: {
          unit: { include: { courses: { include: { trainer: true } } } },
          course: { include: { trainer: true } },
        },
      },
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  res.json(studentCourseList(student.enrollments));
});

// SP037 — real industrial attachment data (was static in the UI even
// though AttachmentPlacement/LogbookEntry models already existed).
meRouter.get("/attachment", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const placement = await prisma.attachmentPlacement.findFirst({
    where: { studentId: student.id },
    include: { employer: true, logbookEntries: { orderBy: { weekNumber: "asc" } } },
    orderBy: { startDate: "desc" },
  });
  if (!placement) return res.json(null);
  res.json(placement);
});

const logbookSchema = z.object({ placementId: z.string(), summary: z.string().min(3) });

meRouter.post("/attachment/logbook", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = logbookSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Write a summary of your week." });

  const placement = await prisma.attachmentPlacement.findUnique({
    where: { id: parsed.data.placementId },
    include: { logbookEntries: true },
  });
  if (!placement) return res.status(404).json({ message: "Placement not found." });

  const nextWeek = placement.logbookEntries.length + 1;
  const entry = await prisma.logbookEntry.create({
    data: { placementId: placement.id, weekNumber: nextWeek, summary: parsed.data.summary },
  });
  res.status(201).json(entry);
});

// SP007 — academic alerts: a real, computed feed rather than a static
// list. Combines the student's own unread Notification rows with three
// live-derived academic signals: a graded-but-failing assessment (score
// below 50% of totalMarks, once results are published), an overdue
// assignment with no submission, and units with academic status "failed".
// Each alert item says exactly what it is and why it fired — no invented
// urgency, no AI judgment call.
meRouter.get("/alerts", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      enrollments: {
        include: {
          unit: { include: { courses: { include: { assignments: true, assessments: true } } } },
        },
      },
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const notifications = await prisma.notification.findMany({
    where: { userId: req.user!.id, readAt: null },
    orderBy: { createdAt: "desc" },
  });

  type Alert = {
    severity: "info" | "warn" | "danger";
    category: string;
    message: string;
    occurredAt: Date;
  };
  const alerts: Alert[] = notifications.map((n) => ({
    severity: "info",
    category: "notification",
    message: n.title,
    occurredAt: n.createdAt,
  }));

  const now = new Date();
  for (const enrollment of student.enrollments) {
    if (enrollment.status === "failed") {
      alerts.push({
        severity: "danger",
        category: "failed_unit",
        message: `${enrollment.unit.title} is recorded as failed.`,
        occurredAt: enrollment.createdAt,
      });
    }
    for (const course of enrollment.unit.courses) {
      for (const assignment of course.assignments) {
        if (assignment.status === "PUBLISHED" && assignment.dueAt < now) {
          const submitted = await prisma.submission.findFirst({
            where: { assignmentId: assignment.id, studentUserId: req.user!.id },
          });
          if (!submitted) {
            alerts.push({
              severity: "warn",
              category: "missing_work",
              message: `"${assignment.title}" (${course.title}) was due ${assignment.dueAt.toLocaleDateString()} and hasn't been submitted.`,
              occurredAt: assignment.dueAt,
            });
          }
        }
      }
      for (const assessment of course.assessments) {
        if (!assessment.resultsPublished) continue;
        const submission = await prisma.submission.findFirst({
          where: { assessmentId: assessment.id, studentUserId: req.user!.id, score: { not: null } },
          orderBy: { submittedAt: "desc" },
        });
        if (
          submission &&
          submission.score !== null &&
          submission.score / assessment.totalMarks < 0.5
        ) {
          alerts.push({
            severity: "danger",
            category: "failed_assessment",
            message: `${assessment.title} (${course.title}): ${submission.score}/${assessment.totalMarks} — below the pass mark.`,
            occurredAt: submission.gradedAt ?? submission.submittedAt,
          });
        }
      }
    }
  }

  alerts.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  res.json(alerts);
});

// SP004 — programme roadmap: every unit in the programme, admission to
// graduation, with the student's actual status against each one.
meRouter.get("/roadmap", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      programme: { include: { units: { orderBy: [{ semester: "asc" }, { code: "asc" }] } } },
      enrollments: true,
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const enrollmentByUnit = new Map(student.enrollments.map((e) => [e.unitId, e]));

  const roadmap = student.programme.units.map((u) => {
    const enrollment = enrollmentByUnit.get(u.id);
    return {
      unitId: u.id,
      code: u.code,
      title: u.title,
      semester: u.semester,
      status: enrollment?.status ?? "not_started",
      grade: enrollment?.finalGrade ?? null,
    };
  });

  res.json(roadmap);
});

// SP029 — AI competency-gap analysis, done honestly as deterministic set
// comparison rather than an actual AI call: every competency defined for
// the student's programme, minus the ones the student has already reached
// "competent" or "advanced" on. No model inference involved — this is a
// real, explainable gap list.
meRouter.get("/competency-gaps", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      programme: { include: { competencies: true } },
      competencyRecords: true,
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const achievedIds = new Set(
    student.competencyRecords.filter((r) => r.level !== "developing").map((r) => r.competencyId),
  );
  const developingRecordByCompetency = new Map(
    student.competencyRecords
      .filter((r) => r.level === "developing")
      .map((r) => [r.competencyId, r]),
  );

  const gaps = student.programme.competencies
    .filter((c) => !achievedIds.has(c.id))
    .map((c) => ({
      competencyId: c.id,
      name: c.name,
      description: c.description,
      status: developingRecordByCompetency.has(c.id) ? "developing" : "not_started",
    }));

  res.json({
    totalCompetencies: student.programme.competencies.length,
    achievedCount: achievedIds.size,
    gaps,
  });
});

// SP030 — student knowledge notebook: purely self-service notes, including
// ones saved directly from an AI tutor reply. Only the owning student can
// read or write their own entries.
meRouter.get("/notebook", requireAuth, async (req: AuthedRequest, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const unitId = typeof req.query.unitId === "string" ? req.query.unitId : undefined;
  res.json(await listJournal(req.user!.id, q, unitId));
});

meRouter.post("/notebook", requireAuth, async (req: AuthedRequest, res) => {
  const r = await addJournalEntry(req.user!.id, req.body);
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res.status(201).json(r.value);
});

meRouter.patch("/notebook/:id", requireAuth, async (req: AuthedRequest, res) => {
  const r = await editJournalEntry(req.user!.id, req.params.id, req.body);
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res.json(r.value);
});

meRouter.delete("/notebook/:id", requireAuth, async (req: AuthedRequest, res) => {
  const entry = await prisma.notebookEntry.findUnique({ where: { id: req.params.id } });
  if (!entry || entry.studentUserId !== req.user!.id) {
    return res.status(404).json({ message: "Notebook entry not found." });
  }
  await prisma.notebookEntry.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

// SP023 — digital portfolio: a student-curated showcase, distinct from any
// official academic record. Adding an item here changes nothing else.
meRouter.get("/portfolio", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const items = await prisma.portfolioItem.findMany({
    where: { studentId: student.id },
    orderBy: { addedAt: "desc" },
    include: {
      verifications: {
        orderBy: { createdAt: "desc" },
        select: { outcome: true, method: true, note: true, createdAt: true },
      },
    }, // A23 (PORT016)
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: items.flatMap((i) => i.fileAssetIds) } },
    select: { id: true, originalName: true },
  });
  const nameOf = new Map(assets.map((a) => [a.id, a.originalName]));
  res.json(
    items.map((i) => ({
      ...i,
      verification: currentVerification(i.verifications),
      files: i.fileAssetIds.map((id) => ({ assetId: id, name: nameOf.get(id) ?? "File" })),
    })),
  );
});

meRouter.post("/portfolio", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const r = await addPortfolioItem(student.id, req.body, req.user!.id);
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res.status(201).json(r.value);
});

meRouter.patch("/portfolio/:id", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const r = await editPortfolioItem(student.id, req.params.id, req.body, req.user!.id);
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res.json(r.value);
});

meRouter.delete("/portfolio/:id", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const item = await prisma.portfolioItem.findUnique({ where: { id: req.params.id } });
  if (!item || item.studentId !== student.id) {
    return res.status(404).json({ message: "Portfolio item not found." });
  }
  await prisma.portfolioItem.delete({ where: { id: req.params.id } });
  res.status(204).send();
});
