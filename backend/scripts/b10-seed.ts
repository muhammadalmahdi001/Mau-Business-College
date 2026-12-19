// B10 fixtures for the department / programme desks. Run after b6-seed.ts.
// Builds two departments (ICT, Business) each with a unit, courses, trainers, timetable (ICT has a deliberate trainer + cohort clash),
// enrolments, attendance, assessments with graded/ungraded submissions, support referrals, quality reviews and corrective actions.
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { PASSWORD } from "./b4-seed.js";

const p = prisma as any;
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = (email: string, role: string) =>
    p.user.upsert({
      where: { email },
      update: { passwordHash: hash, isActive: true, mustChangePassword: false },
      create: { email, passwordHash: hash, role, isActive: true },
    });
  const bus = await p.programme.findUnique({ where: { slug: "b4-dip-business" } });
  const dig = await p.programme.findUnique({ where: { slug: "b4-cert-digital" } });
  if (!bus || !dig) throw new Error("Run b4/b5/b6 seeds first");

  // departments + heads
  const head = await user("department_head@b4.test", "DEPARTMENT_HEAD");
  const headProfile = await p.staffProfile.findUnique({ where: { userId: head.id } });
  const dICT = await p.department.upsert({
    where: { name: "ICT" },
    update: { headStaffId: headProfile?.id ?? null },
    create: { name: "ICT", headStaffId: headProfile?.id ?? null },
  });
  const dBUS = await p.department.upsert({
    where: { name: "Business" },
    update: {},
    create: { name: "Business" },
  });
  await p.programme.update({ where: { id: dig.id }, data: { departmentId: dICT.id } });
  await p.programme.update({ where: { id: bus.id }, data: { departmentId: dBUS.id } });
  // a second head for Business (to prove scoping)
  const head2 = await user("department_head2@b4.test", "DEPARTMENT_HEAD");
  await p.staffProfile.upsert({
    where: { userId: head2.id },
    update: { department: "Business" },
    create: { userId: head2.id, fullName: "Business Head", department: "Business" },
  });
  await p.department.update({
    where: { id: dBUS.id },
    data: { headStaffId: (await p.staffProfile.findUnique({ where: { userId: head2.id } })).id },
  });
  await p.staffProfile
    .update({ where: { userId: head.id }, data: { department: "ICT" } })
    .catch(() => null);
  const coord2 = await user("programme_coordinator2@b4.test", "PROGRAMME_COORDINATOR");
  await p.staffProfile.upsert({
    where: { userId: coord2.id },
    update: {},
    create: { userId: coord2.id, fullName: "Coordinator Two", department: "Business" },
  });

  // trainers
  const t1u = await user("trainer@b4.test", "TRAINER");
  const t1 = await p.trainer.upsert({
    where: { userId: t1u.id },
    update: { department: "ICT" },
    create: { userId: t1u.id, fullName: "Trainer Test", department: "ICT" },
  });
  const t2u = await user("trainer2@b4.test", "TRAINER");
  const t2 = await p.trainer.upsert({
    where: { userId: t2u.id },
    update: { department: "Business" },
    create: { userId: t2u.id, fullName: "Trainer Two", department: "Business" },
  });

  // units + courses
  const mkUnit = (programmeId: string, code: string, title: string) =>
    p.unit.upsert({
      where: { id: `b10-unit-${code}` },
      update: {},
      create: {
        id: `b10-unit-${code}`,
        programmeId,
        code,
        title,
        semester: 1,
        learningOutcomes: [],
      },
    });
  const uICT = await mkUnit(dig.id, "ICT101", "Computing foundations");
  const uBUS = await mkUnit(bus.id, "BUS101", "Business foundations");
  const mkCourse = (id: string, unitId: string, title: string, trainerId: string, mode: string) =>
    p.course.upsert({
      where: { id },
      update: {},
      create: {
        id,
        unitId,
        title,
        trainerId,
        deliveryMode: mode,
        publishedAt: daysAgo(60),
        startDate: daysAgo(50),
        endDate: new Date(Date.now() + 40 * 86400000),
      },
    });
  const cNet = await mkCourse("b10-c-net", uICT.id, "Networking Basics", t1.id, "online");
  const cWeb = await mkCourse("b10-c-web", uICT.id, "Web Design", t1.id, "blended");
  const cAcc = await mkCourse("b10-c-acc", uBUS.id, "Accounting 1", t2.id, "in_person");
  const cMkt = await mkCourse("b10-c-mkt", uBUS.id, "Marketing", t2.id, "online");

  // timetable: ICT trainer clash Mon 09:00-10:00; Business has none
  await p.timetableEntry.deleteMany({
    where: { courseId: { in: [cNet.id, cWeb.id, cAcc.id, cMkt.id] } },
  });
  for (const [c, d, s, e] of [
    [cNet, 1, "08:00", "10:00"],
    [cWeb, 1, "09:00", "11:00"],
    [cAcc, 2, "08:00", "10:00"],
    [cMkt, 2, "10:00", "12:00"],
  ] as const)
    await p.timetableEntry.create({
      data: { courseId: c.id, dayOfWeek: d, startTime: s, endTime: e },
    });

  // students
  const mkStudent = async (email: string, num: string, name: string, programmeId: string) => {
    const u = await user(email, "STUDENT");
    return p.student.upsert({
      where: { userId: u.id },
      update: {},
      create: {
        userId: u.id,
        studentNumber: num,
        admissionNumber: "ADM-" + num,
        fullName: name,
        programmeId,
        intake: "2026-JAN",
        studyMode: "Virtual",
      },
    });
  };
  const ictS = [
    await p.student.findFirst({ where: { studentNumber: "S-B5-002" } }),
    await mkStudent("student10@b10.test", "S-B10-010", "Ict Learner Ten", dig.id),
    await mkStudent("student11@b10.test", "S-B10-011", "Ict Learner Eleven", dig.id),
  ];
  const busS = [
    await p.student.findFirst({ where: { studentNumber: "S-B5-001" } }),
    await p.student.findFirst({ where: { studentNumber: "S-B5-003" } }),
    await mkStudent("student12@b10.test", "S-B10-012", "Business Learner Twelve", bus.id),
  ];
  const plan: [any, any[], any][] = [
    [cNet, ictS, uICT],
    [cWeb, ictS, uICT],
    [cAcc, busS, uBUS],
    [cMkt, busS, uBUS],
  ];
  for (const [c, ss, u] of plan)
    for (const s of ss)
      await p.enrollment.upsert({
        where: {
          studentId_unitId_semester: { studentId: s.id, unitId: u.id, semester: "2026-S1-" + c.id },
        },
        update: {},
        create: { studentId: s.id, unitId: u.id, courseId: c.id, semester: "2026-S1-" + c.id },
      });

  // attendance: 5 sessions each; learner index 0 attends all, 1 attends 3 of 5 (60%), 2 attends 1 of 5 (20%)
  await p.attendanceRecord.deleteMany({
    where: { courseId: { in: [cNet.id, cWeb.id, cAcc.id, cMkt.id] } },
  });
  for (const [c, ss] of plan)
    for (let si = 0; si < ss.length; si++)
      for (let d = 0; d < 5; d++) {
        const present = si === 0 ? true : si === 1 ? d < 3 : d < 1;
        await p.attendanceRecord.create({
          data: {
            studentId: ss[si].id,
            courseId: c.id,
            sessionDate: daysAgo(35 - d * 7),
            present,
            status: present ? "PRESENT" : "ABSENT",
            recordedById: t1u.id,
          },
        });
      }

  // assessments + submissions (first learner graded, second submitted-not-graded, third none)
  for (const [c, ss] of plan) {
    const id = "b10-a-" + c.id;
    await p.assessment.upsert({
      where: { id },
      update: {},
      create: { id, courseId: c.id, title: c.title + " CAT 1", type: "CAT", totalMarks: 30 },
    });
    await p.submission.deleteMany({ where: { assessmentId: id } });
    await p.submission.create({
      data: {
        assessmentId: id,
        studentUserId: ss[0].userId,
        score: 24,
        gradedAt: daysAgo(5),
        gradedById: t1u.id,
      },
    });
    await p.submission.create({ data: { assessmentId: id, studentUserId: ss[1].userId } });
  }

  // support referrals
  await p.supportReferral.deleteMany({ where: { reason: { startsWith: "B10 " } } });
  for (const [s, urg, st] of [
    [ictS[1], "high", "open"],
    [ictS[2], "normal", "open"],
    [ictS[2], "normal", "closed"],
    [busS[1], "high", "open"],
  ] as const)
    await p.supportReferral.create({
      data: {
        studentId: s.id,
        trainerUserId: t1u.id,
        courseId: null,
        category: "attendance",
        reason: "B10 low attendance follow-up",
        urgency: urg,
        status: st,
      },
    });

  // attachment placements: give the digital learner one with no supervisor + one ending soon
  const emp = await p.employer.findFirst();
  await p.attachmentPlacement.deleteMany({ where: { studentId: ictS[1].id } });
  await p.attachmentPlacement.create({
    data: {
      studentId: ictS[1].id,
      employerId: emp.id,
      supervisorName: null,
      startDate: daysAgo(60),
      endDate: new Date(Date.now() + 10 * 86400000),
      status: "active",
    },
  });

  // quality reviews + corrective actions (one overdue)
  const qa = await user("qa_officer@b4.test", "QA_OFFICER");
  await p.correctiveAction.deleteMany({ where: { description: { startsWith: "B10 " } } });
  await p.qualityReview.deleteMany({ where: { title: { startsWith: "B10 " } } });
  const mkQR = (c: any, status: string, note: string) =>
    p.qualityReview.create({
      data: {
        kind: "course_review",
        subjectType: "course",
        subjectId: c.id,
        subjectLabel: c.title,
        title: "B10 review of " + c.title,
        status,
        requestedById: qa.id,
        decisionNote: note,
      },
    });
  const qIct = await mkQR(
    cNet,
    "changes_requested",
    "Assessment weighting does not match the unit outcomes.",
  );
  const qBus = await mkQR(cAcc, "rejected", "Missing learning outcomes mapping.");
  await p.correctiveAction.create({
    data: {
      description: "B10 Re-map assessment weightings (ICT)",
      assignedToId: head.id,
      createdById: qa.id,
      qualityReviewId: qIct.id,
      dueDate: daysAgo(4),
      status: "open",
    },
  });
  await p.correctiveAction.create({
    data: {
      description: "B10 Add outcomes map (Business)",
      assignedToId: head2.id,
      createdById: qa.id,
      qualityReviewId: qBus.id,
      dueDate: new Date(Date.now() + 20 * 86400000),
      status: "in_progress",
    },
  });
  // competency records for the employer desk: S-B5-001 competent (unverified) + advanced, S-B5-002 still developing
  await p.competencyRecord.deleteMany({ where: { evidenceSummary: { startsWith: "B10 " } } });
  const comp = async (programmeId: string, name: string) =>
    (await p.competency.findFirst({ where: { programmeId, name } })) ??
    p.competency.create({ data: { programmeId, name } });
  const cBus = await comp(bus.id, "B10 Prepare a cash-flow statement"),
    cBus2 = await comp(bus.id, "B10 Serve a customer professionally");
  const s1 = await p.student.findFirst({ where: { studentNumber: "S-B5-001" } }),
    s2 = await p.student.findFirst({ where: { studentNumber: "S-B5-002" } });
  await p.competencyRecord.create({
    data: {
      studentId: s1.id,
      competencyId: cBus.id,
      level: "competent",
      evidenceSummary: "B10 observed by trainer",
      achievedAt: daysAgo(10),
    },
  });
  await p.competencyRecord.create({
    data: {
      studentId: s1.id,
      competencyId: cBus2.id,
      level: "advanced",
      evidenceSummary: "B10 observed by trainer",
      achievedAt: daysAgo(8),
    },
  });
  const cDig = await comp(dig.id, "B10 Configure a small network");
  await p.competencyRecord.create({
    data: {
      studentId: s2.id,
      competencyId: cDig.id,
      level: "developing",
      evidenceSummary: "B10 in progress",
    },
  });
  // trainer standing: trainer = licence due soon, induction/background missing; trainer2 = complete
  await p.trainer.update({
    where: { id: t1.id },
    data: {
      tvetaLicenceNumber: "TVETA/TR/0101",
      licenceExpiry: new Date(Date.now() + 40 * 86400000),
      licenceVerified: true,
      licenceVerifiedAt: daysAgo(100),
      codeOfConductSignedAt: daysAgo(90),
      inductionCompletedAt: null,
      backgroundCheckClearedAt: null,
    },
  });
  await p.trainer.update({
    where: { id: t2.id },
    data: {
      tvetaLicenceNumber: "TVETA/TR/0202",
      licenceExpiry: new Date(Date.now() + 400 * 86400000),
      licenceVerified: true,
      licenceVerifiedAt: daysAgo(100),
      codeOfConductSignedAt: daysAgo(90),
      inductionCompletedAt: daysAgo(80),
      backgroundCheckClearedAt: daysAgo(80),
    },
  });
  // peer-moderation tasks: trainer2 reviews an ICT course (no conflict); trainer is asked to review a course they teach (conflict)
  await p.qualityReview.deleteMany({ where: { title: { startsWith: "B10 peer" } } });
  const mkPeer = (c: any, who: string, due: Date) =>
    p.qualityReview.create({
      data: {
        kind: "content_moderation",
        subjectType: "course",
        subjectId: c.id,
        subjectLabel: c.title,
        title: "B10 peer moderation of " + c.title,
        status: "requested",
        requestedById: qa.id,
        assigneeId: who,
        dueDate: due,
      },
    });
  await mkPeer(cWeb, t2u.id, new Date(Date.now() + 14 * 86400000));
  await mkPeer(cAcc, t2u.id, daysAgo(2)); // t2 teaches cAcc -> conflict of interest
  console.log("b10-seed done");
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
