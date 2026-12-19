// B5: extends the B4 seed with the roles and students the B5 flows need. Run after b4-seed.ts:
// PRISMA_PG_ADAPTER=1 DATABASE_URL=... npx tsx scripts/b5-seed.ts
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { PASSWORD } from "./b4-seed.js";

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const prog = await prisma.programme.findFirst({ where: { slug: "b4-dip-business" } });
  const other = await prisma.programme.findFirst({ where: { slug: "b4-cert-digital" } });
  if (!prog || !other) throw new Error("Run b4-seed.ts first.");
  const mk = async (email: string, role: string) =>
    prisma.user.upsert({
      where: { email },
      update: { passwordHash: hash, isActive: true, mustChangePassword: false },
      create: { email, passwordHash: hash, role: role as never, isActive: true },
    });
  for (const role of [
    "FINANCE_OFFICER",
    "REGULATORY_INSPECTOR",
    "AUDITOR",
    "ICT_ADMIN",
    "QA_OFFICER",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
    "TRAINER",
  ]) {
    const u = await mk(`${role.toLowerCase()}@b4.test`, role);
    await prisma.staffProfile
      .upsert({
        where: { userId: u.id },
        update: {},
        create: {
          userId: u.id,
          fullName: `${role.replace(/_/g, " ").toLowerCase()} test`,
          department: "Business",
        } as never,
      })
      .catch(() => null);
  }
  const students = [
    {
      email: "student@b4.test",
      n: "S-B5-001",
      name: "Student One",
      programmeId: prog.id,
      status: "ACTIVE",
    },
    {
      email: "student2@b4.test",
      n: "S-B5-002",
      name: "Student Two",
      programmeId: other.id,
      status: "ACTIVE",
    },
    {
      email: "student3@b4.test",
      n: "S-B5-003",
      name: "Student Three",
      programmeId: prog.id,
      status: "SUSPENDED",
    },
  ];
  for (const s of students) {
    const u = await mk(s.email, "STUDENT");
    await prisma.student.upsert({
      where: { userId: u.id },
      update: { academicStatus: s.status as never },
      create: {
        userId: u.id,
        studentNumber: s.n,
        admissionNumber: `ADM-${s.n}`,
        fullName: s.name,
        programmeId: s.programmeId,
        intake: "2026-JAN",
        studyMode: "Virtual",
        academicStatus: s.status as never,
      },
    });
  }
  console.log("b5 seed ok");
}
main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
