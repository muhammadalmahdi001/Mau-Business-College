import type { Prisma } from "@prisma/client";

// Email (case-insensitive) or, for a number, a student/admission number or a staff/trainer number.
// A4 (IAM034): staff could previously sign in by email only.
export function loginIdentityWhere(identity: string): Prisma.UserWhereInput {
  const value = identity.trim();
  if (value.includes("@")) {
    return { email: { equals: value, mode: "insensitive" } };
  }
  const eq = { equals: value, mode: "insensitive" as const };
  return {
    OR: [
      { student: { is: { OR: [{ studentNumber: eq }, { admissionNumber: eq }] } } },
      { staff: { is: { staffNumber: eq } } },
      { trainer: { is: { staffNumber: eq } } },
    ],
  };
}
