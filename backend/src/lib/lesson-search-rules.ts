// A22 (SRCH003/SRCH004/SRCH013) — which lessons a caller may find in the global search. Pure: returns a Prisma `where` fragment.
// Learners: published + approved lessons in courses whose unit they are enrolled in (not withdrawn). Trainers: their own courses.
// Oversight roles: everything. Everyone else: nothing.
export const LESSON_SEARCH_ALL_ROLES = [
  "SUPER_ADMIN",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
] as const;

export function lessonSearchWhere(role: string, userId: string): Record<string, unknown> | null {
  if ((LESSON_SEARCH_ALL_ROLES as readonly string[]).includes(role)) return {};
  if (role === "TRAINER") return { module: { course: { trainer: { userId } } } };
  if (role === "STUDENT") {
    return {
      isPublished: true,
      approvalStatus: "approved",
      module: {
        course: {
          unit: { enrollments: { some: { status: { not: "withdrawn" }, student: { userId } } } },
        },
      },
    };
  }
  return null;
}
