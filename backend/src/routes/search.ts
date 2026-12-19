// Batch 69 — KUX-014: one search box across what the caller is allowed to find.
import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { lessonSearchWhere } from "../lib/lesson-search-rules.js"; // A22
import { analytics, correction, logQuery, suggest } from "../lib/search-suggest-service.js"; // A31 SRCH023
import { requireRole } from "../middleware/auth.js";

export const searchRouter = Router();
const STUDENT_DATA_ROLES = new Set([
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
]);
const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });

searchRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const q = String(req.query.q ?? "")
    .trim()
    .slice(0, 60);
  if (q.length < 2) return res.json({ q, results: [] });
  const { id, role } = req.user!;
  type R = { type: string; title: string; subtitle?: string; url: string };
  const jobs: Promise<R[]>[] = [
    prisma.programme
      .findMany({
        where: { OR: [{ name: contains(q) }, { slug: contains(q) }] },
        select: { name: true, slug: true },
        take: 5,
      })
      .then((rows) =>
        rows.map((p) => ({ type: "Programme", title: p.name, url: `/programmes/${p.slug}` })),
      ),
    prisma.libraryResource
      .findMany({
        where: { OR: [{ title: contains(q) }, { author: contains(q) }, { subject: contains(q) }] },
        select: { title: true, author: true, type: true, licence: true },
        take: 5,
      })
      .then((rows) =>
        rows.map((r) => ({
          type: "Library",
          title: r.title,
          subtitle: [r.type, r.author, r.licence === "restricted" ? "access restricted" : null]
            .filter(Boolean)
            .join(" · "),
          url: role === "STUDENT" ? "/student/library" : "/admin/library",
        })),
      ),
  ];
  if (role === "STUDENT") {
    jobs.push(
      prisma.enrollment
        .findMany({
          where: {
            student: { userId: id },
            unit: { OR: [{ title: contains(q) }, { code: contains(q) }] },
          },
          select: { unit: { select: { code: true, title: true } } },
          take: 5,
        })
        .then((rows) =>
          rows.map((e) => ({
            type: "My unit",
            title: e.unit.title,
            subtitle: e.unit.code,
            url: "/student/courses",
          })),
        ),
    );
  } else if (role === "TRAINER") {
    jobs.push(
      prisma.course
        .findMany({
          where: { trainer: { userId: id }, title: contains(q) },
          select: { title: true },
          take: 5,
        })
        .then((rows) =>
          rows.map((c) => ({ type: "My course", title: c.title, url: "/trainer/courses" })),
        ),
    );
  }
  if (STUDENT_DATA_ROLES.has(role)) {
    jobs.push(
      prisma.student
        .findMany({
          where: {
            OR: [
              { fullName: contains(q) },
              { studentNumber: contains(q) },
              { admissionNumber: contains(q) },
            ],
          },
          select: { fullName: true, studentNumber: true, academicStatus: true },
          take: 8,
        })
        .then((rows) =>
          rows.map((s) => ({
            type: "Student",
            title: s.fullName,
            subtitle: `${s.studentNumber} · ${s.academicStatus}`,
            url: "/admin/students",
          })),
        ),
    );
  }
  // A22 (SRCH003/004/013): lessons, limited to what this caller may open.
  const lessonScope = lessonSearchWhere(role, id);
  if (lessonScope) {
    jobs.push(
      prisma.lesson
        .findMany({
          where: {
            AND: [
              lessonScope,
              {
                OR: [
                  { title: contains(q) },
                  { category: contains(q) },
                  { tags: { has: q.toLowerCase() } },
                ],
              },
            ],
          },
          select: { id: true, title: true, module: { select: { title: true, courseId: true } } },
          take: 8,
        })
        .then((rows) =>
          rows.map((l) => ({
            type: "Lesson",
            title: l.title,
            subtitle: l.module.title,
            url: role === "STUDENT" ? "/student/courses" : `/trainer/courses`,
          })),
        ),
    );
  }
  const results = (await Promise.all(jobs.map((j) => j.catch(() => [] as R[])))).flat();
  // A31 SRCH023: typo tolerance when nothing matched, and a query log for analytics.
  const didYouMean = results.length === 0 ? await correction(q).catch(() => null) : null;
  void logQuery(q, results.length, role);
  res.json({ q, results, didYouMean });
});

// A31 SRCH023: autocomplete (visible titles only: programmes, units, published lessons).
searchRouter.get("/suggest", requireAuth, async (req: AuthedRequest, res) => {
  const q = String(req.query.q ?? "")
    .trim()
    .slice(0, 60);
  if (q.length < 2) return res.json({ q, suggestions: [] });
  try {
    res.json(await suggest(q));
  } catch {
    res.json({ q, suggestions: [] });
  }
});

searchRouter.get(
  "/analytics",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await analytics(Number(req.query.days) || 30));
    } catch {
      res.status(500).json({ message: "Something went wrong on our side." });
    }
  },
);
