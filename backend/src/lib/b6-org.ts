// B6 shared helpers: who is an employer user, which employer they act for, and what an alumnus is.
import { prisma } from "./prisma.js";
import { fail, type Actor } from "./gov-common.js";

export const ORG_ROLES = [
  { id: "owner", label: "Owner", can: "Everything, including adding and removing people" },
  {
    id: "manager",
    label: "Manager",
    can: "Confirm completions, post opportunities, message the college",
  },
  {
    id: "supervisor",
    label: "Supervisor",
    can: "See assigned trainees only and give feedback on them",
  },
  { id: "viewer", label: "Viewer", can: "Read-only view of assigned trainees" },
] as const;
export type OrgRole = (typeof ORG_ROLES)[number]["id"];

export type EmployerSeat = { employerId: string; employerName: string; orgRole: OrgRole };

/** The employer an EMPLOYER user acts for. The legacy EmployerProfile row counts as an owner seat. */
export async function seatOf(actor: Actor): Promise<EmployerSeat> {
  if (actor.role !== "EMPLOYER") fail(403, "This is for employer accounts.");
  const seat = await prisma.b6EmployerOrgUser.findFirst({
    where: { userId: actor.id, status: "active" },
    orderBy: { addedAt: "asc" },
  });
  if (seat) {
    const e = await prisma.employer.findUnique({
      where: { id: seat.employerId },
      select: { name: true },
    });
    return {
      employerId: seat.employerId,
      employerName: e?.name ?? "Employer",
      orgRole: seat.orgRole as OrgRole,
    };
  }
  const prof = await prisma.employerProfile.findUnique({
    where: { userId: actor.id },
    select: { employerId: true, employer: { select: { name: true } } },
  });
  if (!prof)
    fail(403, "Your account is not linked to an employer yet. Ask the college to link it.");
  return { employerId: prof.employerId, employerName: prof.employer.name, orgRole: "owner" };
}
export const canManageOrg = (s: EmployerSeat) => s.orgRole === "owner";
export const canActAsManager = (s: EmployerSeat) =>
  s.orgRole === "owner" || s.orgRole === "manager";

/** Placements the seat may see: owners and managers see every placement of the employer; supervisors and viewers only those assigned to them. */
export async function placementIdsFor(actor: Actor, seat: EmployerSeat): Promise<string[]> {
  if (canActAsManager(seat)) {
    const rows = await prisma.attachmentPlacement.findMany({
      where: { employerId: seat.employerId },
      select: { id: true },
      take: 1000,
    });
    return rows.map((r) => r.id);
  }
  const rows = await prisma.b6SupervisorAssignment.findMany({
    where: { userId: actor.id, endedAt: null },
    select: { placementId: true },
    take: 500,
  });
  const mine = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) }, employerId: seat.employerId },
    select: { id: true },
  });
  return mine.map((r) => r.id);
}
export async function mayUsePlacement(actor: Actor, seat: EmployerSeat, placementId: string) {
  const ids = await placementIdsFor(actor, seat);
  if (!ids.includes(placementId)) fail(403, "That trainee is not assigned to you.");
}

export async function alumniUserIds(filter: {
  graduationYears?: number[];
  programmeIds?: string[];
}): Promise<
  { id: string; email: string; graduationYear: number | null; programmeId: string | null }[]
> {
  const users = await prisma.user.findMany({
    where: { role: "ALUMNUS", isActive: true },
    select: { id: true, email: true },
    take: 5000,
  });
  const profiles = await prisma.b6AlumniProfile.findMany({
    where: { userId: { in: users.map((u) => u.id) } },
    select: { userId: true, graduationYear: true, programmeId: true },
  });
  const students = await prisma.student.findMany({
    where: { userId: { in: users.map((u) => u.id) } },
    select: { userId: true, programmeId: true },
  });
  const pm = new Map(profiles.map((p) => [p.userId, p]));
  const sm = new Map(students.map((s) => [s.userId, s]));
  const years = filter.graduationYears ?? [];
  const progs = filter.programmeIds ?? [];
  return users
    .map((u) => ({
      id: u.id,
      email: u.email,
      graduationYear: pm.get(u.id)?.graduationYear ?? null,
      programmeId: pm.get(u.id)?.programmeId ?? sm.get(u.id)?.programmeId ?? null,
    }))
    .filter(
      (u) =>
        (!years.length || (u.graduationYear !== null && years.includes(u.graduationYear))) &&
        (!progs.length || (u.programmeId !== null && progs.includes(u.programmeId))),
    );
}
