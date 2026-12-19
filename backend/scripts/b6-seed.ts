// B6: extends the B5 seed with alumni, employer users, a counsellor and placements for the B6 flows. Run after b5-seed.ts.
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { PASSWORD } from "./b4-seed.js";

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const prog = await prisma.programme.findFirst({ where: { slug: "b4-dip-business" } });
  const other = await prisma.programme.findFirst({ where: { slug: "b4-cert-digital" } });
  if (!prog || !other) throw new Error("Run b4-seed.ts and b5-seed.ts first.");
  const mk = async (email: string, role: string) =>
    prisma.user.upsert({
      where: { email },
      update: { passwordHash: hash, isActive: true, mustChangePassword: false },
      create: { email, passwordHash: hash, role: role as never, isActive: true },
    });
  const sp = async (u: { id: string }, name: string) =>
    prisma.staffProfile
      .upsert({
        where: { userId: u.id },
        update: {},
        create: { userId: u.id, fullName: name, department: "Business" } as never,
      })
      .catch(() => null);
  await sp(await mk("counsellor@b4.test", "COUNSELLOR"), "Counsellor Test");
  for (let i = 1; i <= 7; i++) {
    const u = await mk(`alumnus${i === 1 ? "" : i}@b4.test`, "ALUMNUS");
    await prisma.student.upsert({
      where: { userId: u.id },
      update: {},
      create: {
        userId: u.id,
        studentNumber: `S-B6-A${i}`,
        admissionNumber: `ADM-B6-A${i}`,
        fullName: `Alumnus ${i}`,
        programmeId: i % 2 ? prog.id : other.id,
        intake: "2023-JAN",
        studyMode: "Virtual",
        academicStatus: "GRADUATED" as never,
      },
    });
  }
  const e1 =
    (await prisma.employer.findFirst({ where: { name: "B6 Acme Ltd" } })) ??
    (await prisma.employer.create({
      data: {
        name: "B6 Acme Ltd",
        sector: "Manufacturing",
        location: "Nakuru",
        contactEmail: "hr@acme.test",
      },
    }));
  const e2 =
    (await prisma.employer.findFirst({ where: { name: "B6 Other Co" } })) ??
    (await prisma.employer.create({
      data: {
        name: "B6 Other Co",
        sector: "Retail",
        location: "Nairobi",
        contactEmail: "hr@other.test",
      },
    }));
  const u1 = await mk("employer@b4.test", "EMPLOYER");
  const u2 = await mk("employer2@b4.test", "EMPLOYER");
  await prisma.employerProfile.upsert({
    where: { userId: u1.id },
    update: {},
    create: { userId: u1.id, employerId: e1.id },
  });
  await prisma.employerProfile.upsert({
    where: { userId: u2.id },
    update: {},
    create: { userId: u2.id, employerId: e2.id },
  });
  const s1 = await prisma.student.findFirst({ where: { studentNumber: "S-B5-001" } });
  const s2 = await prisma.student.findFirst({ where: { studentNumber: "S-B5-002" } });
  const now = Date.now();
  const D = 86_400_000;
  const mkp = async (
    studentId: string,
    employerId: string,
    startOff: number,
    endOff: number,
    status: string,
  ) =>
    (await prisma.attachmentPlacement.findFirst({ where: { studentId, employerId, status } })) ??
    prisma.attachmentPlacement.create({
      data: {
        studentId,
        employerId,
        supervisorName: "Jane Supervisor",
        startDate: new Date(now + startOff * D),
        endDate: new Date(now + endOff * D),
        status,
      },
    });
  const old = await mkp(s1!.id, e1.id, -1100, -1000, "completed"); // ended ~33 months ago, eligible for disposal
  const act = await mkp(s2!.id, e1.id, -60, 10, "active"); // ends in 10 days: completion window is open
  await mkp(s1!.id, e2.id, -30, 60, "active");
  for (const w of [1, 2, 3]) {
    if (!(await prisma.logbookEntry.findFirst({ where: { placementId: old.id, weekNumber: w } })))
      await prisma.logbookEntry.create({
        data: {
          placementId: old.id,
          weekNumber: w,
          summary: `Week ${w} work`,
          supervisorSignOff: true,
        },
      });
  }
  for (const w of [1, 2]) {
    if (!(await prisma.logbookEntry.findFirst({ where: { placementId: act.id, weekNumber: w } })))
      await prisma.logbookEntry.create({
        data: { placementId: act.id, weekNumber: w, summary: `Week ${w} tasks at the factory` },
      });
  }
  const cs = await prisma.counsellingRequest.findFirst({ where: { studentId: s1!.id } });
  if (!cs) {
    await prisma.counsellingRequest.create({
      data: {
        studentId: s1!.id,
        reason: "Stress about exams",
        status: "completed",
        closedAt: new Date(now - 3000 * D),
        counsellorNote: "private note",
      },
    });
    await prisma.counsellingRequest.create({
      data: { studentId: s2!.id, reason: "Needs help with timetable", status: "completed" },
    });
  }
  console.log("b6 seed ok");
}
main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
