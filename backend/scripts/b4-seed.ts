// B4: seed a throw-away database with one user per role the B2/B3 desks use, two programmes and some applications,
// so scripts/b4-smoke.ts can call every route. Run: PRISMA_PG_ADAPTER=1 DATABASE_URL=... npx tsx scripts/b4-seed.ts
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";

export const PASSWORD = "B4-smoke-Password-2026!";
export const ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "HR_OFFICER",
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "QA_OFFICER",
  "AUDITOR",
  "BOARD_MEMBER",
  "ICT_ADMIN",
  "DEPARTMENT_HEAD",
  "TRAINER",
  "FINANCE_OFFICER",
  "PROGRAMME_COORDINATOR",
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "EXAMINATION_OFFICER",
] as const;

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const depts = ["Business", "ICT", "Administration"];
  let i = 0;
  for (const role of ROLES) {
    const email = `${role.toLowerCase()}@b4.test`;
    const u = await prisma.user.upsert({
      where: { email },
      update: { passwordHash: hash, isActive: true, mustChangePassword: false },
      create: { email, passwordHash: hash, role: role as never, isActive: true },
    });
    await prisma.staffProfile
      .upsert({
        where: { userId: u.id },
        update: {},
        create: {
          userId: u.id,
          fullName: `${role
            .replace(/_/g, " ")
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase())} Test`,
          department: depts[i++ % depts.length],
          title: role,
          staffNumber: `B4-${i}`,
          hireDate: new Date("2022-03-01"),
          contractType: "permanent",
        },
      })
      .catch(() => null);
  }
  const progs = [
    {
      slug: "b4-dip-business",
      name: "Diploma in Business Management (B4)",
      qualificationLevel: "TVET Level 6 Diploma",
    },
    {
      slug: "b4-cert-digital",
      name: "Certificate in Digital Skills (B4)",
      qualificationLevel: "TVET Level 4 Certificate",
    },
  ];
  const pids: string[] = [];
  for (const p of progs) {
    const row = await prisma.programme.upsert({
      where: { slug: p.slug },
      update: {},
      create: { ...p, durationSemesters: 4, deliveryMode: "Virtual", approvalStatus: "accredited" },
    });
    pids.push(row.id);
  }
  const names = [
    "Amina Wanjiru",
    "Brian Otieno",
    "Caroline Mwangi",
    "Daniel Kiptoo",
    "Esther Akinyi",
    "Amina Wanjiru",
  ];
  const statuses = [
    "SUBMITTED",
    "UNDER_REVIEW",
    "ADMITTED",
    "WAITLISTED",
    "SUBMITTED",
    "SUBMITTED",
  ] as const;
  for (let k = 0; k < names.length; k++) {
    const email =
      k === 0 ? "applicant@b4.test" : k === 5 ? "applicant.dup@b4.test" : `applicant${k}@b4.test`;
    const a = await prisma.application.upsert({
      where: { refNumber: `B4-APP-${k}` },
      update: {},
      create: {
        refNumber: `B4-APP-${k}`,
        fullName: names[k],
        email,
        phone: k === 5 ? "070000000" + "0" : `07000000${k}0`,
        programmeId: pids[k % 2],
        studyMode: "virtual",
        kcseGrade: ["C+", "B-", "C", "D+", "B", "C+"][k],
        kcseIndex: `1234${k}/2020`,
        status: statuses[k],
      },
    });
    await prisma.document.upsert({
      where: { id: `b4-doc-${k}` },
      update: {},
      create: {
        id: `b4-doc-${k}`,
        applicationId: a.id,
        category: "id_document",
        fileUrl: "https://example.org/x.pdf",
        originalName: "id.pdf",
        mimeType: "application/pdf",
      },
    });
  }
  const ap = await prisma.user.upsert({
    where: { email: "applicant@b4.test" },
    update: { passwordHash: hash },
    create: {
      email: "applicant@b4.test",
      passwordHash: hash,
      role: "APPLICANT" as never,
      isActive: true,
    },
  });
  console.log(JSON.stringify({ applicant: ap.id, programmes: pids }));
}
if (process.argv[1]?.endsWith("b4-seed.ts"))
  main()
    .then(() => prisma.$disconnect())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
