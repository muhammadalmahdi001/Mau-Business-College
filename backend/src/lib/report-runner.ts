// Batch 70 — the saved-report query, shared by GET /reports/:id/run and the scheduled-report job.
import { prisma } from "./prisma.js";
import {
  attainmentRows,
  coverageRows,
  effectivenessRows,
  groupUsage,
  moderationRows,
  resourceUsageRows,
  studentLearningRows,
} from "./institution-report-rules-a28.js"; // A28
import {
  NEW_INSTITUTION_ENTITIES,
  aiUsageRows,
  integrityRows,
  evaluationRows,
  platformUsageRows,
} from "./institution-report-rules.js"; // A27

// A17: `filters` was stored by the report builder and never used; an unknown entity silently returned research projects.
// Institution reports accept { status } (students: academic status; finance/compliance/research: the row status).
export const INSTITUTION_ENTITIES = [
  "students",
  "finance",
  "compliance",
  "research",
  ...NEW_INSTITUTION_ENTITIES,
] as const;
export const isInstitutionEntity = (e: string): boolean =>
  (INSTITUTION_ENTITIES as readonly string[]).includes(e);

export function statusFilter(filters: unknown): string | null {
  if (!filters || typeof filters !== "object") return null;
  const s = (filters as Record<string, unknown>).status;
  return typeof s === "string" && /^[A-Za-z_ -]{1,40}$/.test(s) ? s : null;
}

export async function runSavedReport(entity: string, filters?: unknown): Promise<unknown[]> {
  const status = statusFilter(filters);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where = (status ? { status } : {}) as any;
  if (entity === "students")
    return prisma.student.findMany({
      where: status ? ({ academicStatus: status } as never) : {},
      select: { fullName: true, studentNumber: true, academicStatus: true, programmeId: true },
      take: 500,
    });
  if (entity === "finance")
    return prisma.invoice.findMany({
      where,
      select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
      take: 500,
    });
  if (entity === "compliance")
    return prisma.complianceRequirement.findMany({
      where,
      select: { regulator: true, category: true, requirement: true, status: true },
      take: 500,
    });
  if (entity === "research")
    return prisma.researchProject.findMany({
      where,
      select: { title: true, type: true, status: true },
      take: 500,
    });
  // A27 RPT017/RPT018/RPT024/RPT025 — last 90 days, aggregates only.
  const since = new Date(Date.now() - 90 * 86_400_000);
  if (entity === "ai-usage")
    return aiUsageRows(
      await prisma.aiUsageLog.findMany({
        where: { createdAt: { gte: since } },
        select: {
          feature: true,
          success: true,
          blockedBySafety: true,
          errorReason: true,
          latencyMs: true,
          promptChars: true,
          responseChars: true,
        },
        take: 20000,
      }),
    );
  if (entity === "integrity")
    return integrityRows(
      await prisma.integrityCase.findMany({
        where: { createdAt: { gte: since } },
        select: {
          status: true,
          raisedBy: true,
          assignedToId: true,
          createdAt: true,
          decidedAt: true,
        },
        take: 5000,
      }),
    );
  if (entity === "course-evaluations") {
    const fb = await prisma.courseFeedback.findMany({
      where: { createdAt: { gte: since } },
      select: { courseId: true, type: true, rating: true, course: { select: { title: true } } },
      take: 20000,
    });
    return evaluationRows(
      fb.map((f) => ({
        courseId: f.courseId,
        courseTitle: f.course.title,
        type: f.type,
        rating: f.rating,
      })),
    );
  }
  // A28 RPT001/RPT011/RPT012/RPT023/GRD030/QA016/ANA007/ANA043: last 90 days where time-based; aggregates only.
  if (entity === "resource-usage") {
    const [views, downloads] = await Promise.all([
      prisma.lessonView.findMany({
        where: { viewedAt: { gte: since } },
        select: { lessonId: true, userId: true },
        take: 50000,
      }),
      prisma.materialDownload.findMany({
        where: { downloadedAt: { gte: since } },
        select: { assetId: true, userId: true },
        take: 50000,
      }),
    ]);
    const lessons = await prisma.lesson.findMany({
      where: { id: { in: [...new Set(views.map((v) => v.lessonId))] } },
      select: {
        id: true,
        title: true,
        module: { select: { course: { select: { title: true } } } },
      },
    });
    const assets = await prisma.mediaAsset.findMany({
      where: { id: { in: [...new Set(downloads.map((d) => d.assetId))] } },
      select: { id: true, originalName: true, courseId: true },
    });
    const courseIds = [...new Set(assets.map((a) => a.courseId).filter((c): c is string => !!c))];
    const courses = await prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true },
    });
    const lessonNames = new Map(
      lessons.map((l) => [l.id, { course: l.module.course.title, resource: l.title }]),
    );
    const assetNames = new Map(
      assets.map((a) => [
        a.id,
        {
          course: courses.find((c) => c.id === a.courseId)?.title ?? "No course",
          resource: a.originalName,
        },
      ]),
    );
    return resourceUsageRows([
      ...groupUsage(
        views.map((v) => ({ resourceId: v.lessonId, userId: v.userId })),
        lessonNames,
        "Lesson",
      ),
      ...groupUsage(
        downloads.map((d) => ({ resourceId: d.assetId, userId: d.userId })),
        assetNames,
        "Material",
      ),
    ]).slice(0, 500);
  }
  if (entity === "moderation") {
    const list = await prisma.assessment.findMany({
      where: {
        OR: [
          { scheduledAt: { gte: since } },
          { submissions: { some: { submittedAt: { gte: since } } } },
        ],
      },
      select: {
        title: true,
        totalMarks: true,
        resultsPublished: true,
        resultsApprovedAt: true,
        course: { select: { title: true } },
        externalModerationReviews: {
          select: { outcome: true },
          orderBy: { reviewedAt: "desc" },
          take: 1,
        },
        submissions: {
          select: {
            id: true,
            marks: { select: { markerNumber: true, score: true } },
            amendmentRequests: { select: { status: true } },
          },
        },
      },
      take: 300,
    });
    return moderationRows(
      list.map((a) => ({
        title: a.title,
        course: a.course.title,
        totalMarks: a.totalMarks,
        submissions: a.submissions.length,
        marks: a.submissions.flatMap((s) =>
          s.marks.map((m) => ({
            submissionId: s.id,
            markerNumber: m.markerNumber,
            score: m.score,
          })),
        ),
        amendments: a.submissions.flatMap((s) => s.amendmentRequests),
        externalOutcome: a.externalModerationReviews[0]?.outcome ?? null,
        resultsApproved: !!a.resultsApprovedAt,
        published: a.resultsPublished,
      })),
    );
  }
  if (entity === "curriculum-coverage") {
    const units = await prisma.unit.findMany({
      select: {
        code: true,
        title: true,
        learningOutcomes: true,
        courses: {
          select: {
            modules: {
              select: { lessons: { select: { outcomesCovered: true, isPublished: true } } },
            },
          },
        },
      },
      take: 500,
    });
    return coverageRows(
      units.map((u) => ({
        code: u.code,
        title: u.title,
        outcomes: u.learningOutcomes,
        lessons: u.courses.flatMap((c) => c.modules.flatMap((m) => m.lessons)),
      })),
    );
  }
  if (entity === "outcome-attainment") {
    const resp = await prisma.questionResponse.findMany({
      where: {
        question: { learningOutcomeId: { not: null } },
        submission: { score: { not: null } },
      },
      select: {
        isCorrect: true,
        marksAwarded: true,
        question: {
          select: {
            marks: true,
            learningOutcome: {
              select: {
                code: true,
                description: true,
                level: true,
                unit: { select: { code: true } },
              },
            },
          },
        },
        submission: { select: { studentUserId: true } },
      },
      take: 50000,
    });
    return attainmentRows(
      resp
        .filter(
          (r) =>
            r.question.learningOutcome &&
            r.question.marks > 0 &&
            (r.marksAwarded !== null || r.isCorrect !== null),
        )
        .map((r) => ({
          unit: r.question.learningOutcome!.unit.code,
          outcome:
            `${r.question.learningOutcome!.code} ${r.question.learningOutcome!.description}`.slice(
              0,
              120,
            ),
          level: r.question.learningOutcome!.level,
          studentId: r.submission.studentUserId,
          fraction: Math.min(
            1,
            (r.marksAwarded ?? (r.isCorrect ? r.question.marks : 0)) / r.question.marks,
          ),
        })),
    );
  }
  if (entity === "student-learning") {
    const courses = await prisma.course.findMany({
      where: { archivedAt: null },
      select: {
        id: true,
        title: true,
        _count: { select: { enrollments: true } },
        modules: { select: { lessons: { where: { isPublished: true }, select: { id: true } } } },
        assessments: {
          select: {
            totalMarks: true,
            submissions: { where: { score: { not: null } }, select: { score: true } },
          },
        },
      },
      take: 300,
    });
    const out = [];
    for (const c of courses) {
      const lessonIds = c.modules.flatMap((m) => m.lessons.map((l) => l.id));
      const [viewers, completions] = await Promise.all([
        prisma.lessonView.findMany({
          where: { courseId: c.id, viewedAt: { gte: since } },
          distinct: ["userId"],
          select: { userId: true },
        }),
        lessonIds.length
          ? prisma.lessonProgress.count({ where: { lessonId: { in: lessonIds } } })
          : Promise.resolve(0),
      ]);
      const graded = c.assessments.flatMap((a) =>
        a.submissions.map((s) => ((s.score ?? 0) / Math.max(1, a.totalMarks)) * 100),
      );
      out.push({
        course: c.title,
        enrolled: c._count.enrollments,
        activeViewers: viewers.length,
        lessonsTotal: lessonIds.length,
        completions,
        avgScorePct: graded.length ? graded.reduce((a, b) => a + b, 0) / graded.length : null,
      });
    }
    return studentLearningRows(out);
  }
  if (entity === "learning-effectiveness") {
    const subs = await prisma.submission.findMany({
      where: { score: { not: null }, assessmentId: { not: null }, submittedAt: { gte: since } },
      select: {
        score: true,
        studentUserId: true,
        assessment: {
          select: {
            totalMarks: true,
            passMarkPercent: true,
            course: { select: { unit: { select: { programme: { select: { name: true } } } } } },
          },
        },
      },
      take: 50000,
    });
    return effectivenessRows(
      subs
        .filter((s) => s.assessment && s.assessment.totalMarks > 0)
        .map((s) => ({
          programme: s.assessment!.course.unit.programme.name,
          studentId: s.studentUserId,
          scorePct: ((s.score ?? 0) / s.assessment!.totalMarks) * 100,
          passMark: s.assessment!.passMarkPercent ?? 50,
        })),
    );
  }
  if (entity === "platform-usage") {
    const [views, downloads] = await Promise.all([
      prisma.lessonView.findMany({
        where: { viewedAt: { gte: since } },
        select: { courseId: true, userId: true },
        take: 50000,
      }),
      prisma.materialDownload.groupBy({
        by: ["courseId"],
        where: { downloadedAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);
    const ids = [
      ...new Set([...views.map((v) => v.courseId), ...downloads.map((d) => d.courseId)]),
    ];
    const courses = await prisma.course.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true },
    });
    return platformUsageRows(
      courses.map((c) => ({
        courseId: c.id,
        courseTitle: c.title,
        views: views.filter((v) => v.courseId === c.id),
        downloads: downloads.find((d) => d.courseId === c.id)?._count._all ?? 0,
      })),
    );
  }
  return [];
}
