// B6 ATT-005 attachment agreements: the attachment officer drafts, student and employer sign, the college signs last. A placement cannot start until the agreement is signed.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, clean } from "./b6-util.js";
import { canActAsManager, seatOf } from "./b6-org.js";
import * as R from "./b6-agr-rules.js";

export const ATT_WORK = ["ATTACHMENT_OFFICER", "SUPER_ADMIN"] as const;
export const ATT_SIGN_COLLEGE = [
  "ATTACHMENT_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "REGISTRAR",
  "SUPER_ADMIN",
] as const;
export const ATT_READ = [...ATT_SIGN_COLLEGE, "DEPARTMENT_HEAD", "AUDITOR", "QA_OFFICER"] as const;
const shape = (a: any, p: any, who: Map<string, any>) => ({
  id: a.id,
  placementId: a.placementId,
  version: a.version,
  duties: a.duties,
  hoursPerWeek: a.hoursPerWeek,
  stipendKes: a.stipendKes,
  insuranceCover: a.insuranceCover,
  insuranceRef: a.insuranceRef,
  confidentiality: a.confidentiality,
  supervisorName: a.supervisorName,
  status: a.status,
  statusLabel: R.STATUS_LABEL[a.status] ?? a.status,
  studentSignedAt: a.studentSignedAt,
  employerSignedAt: a.employerSignedAt,
  employerSignedBy: a.employerSignedById ? nameOf(who, a.employerSignedById) : null,
  collegeSignedAt: a.collegeSignedAt,
  collegeSignedBy: a.collegeSignedById ? nameOf(who, a.collegeSignedById) : null,
  waiting: a.status === "sent" ? R.missing(a) : [],
  trainee: p?.student?.fullName ?? "",
  employer: p?.employer?.name ?? "",
  startDate: p?.startDate,
  endDate: p?.endDate,
  placementStatus: p?.status,
});

export async function desk(actor: Actor) {
  may(ATT_READ, actor, "The agreements desk is for the attachment office and senior staff.");
  const [pls, ags] = await Promise.all([
    prisma.attachmentPlacement.findMany({
      where: { status: { in: ["pending", "active"] } },
      include: { student: { select: { fullName: true } }, employer: { select: { name: true } } },
      orderBy: { startDate: "asc" },
      take: 300,
    }),
    prisma.b6AttachmentAgreement.findMany({ take: 500 }),
  ]);
  const who = await people(
    ags.flatMap((a) => [a.employerSignedById ?? "", a.collegeSignedById ?? ""]).filter(Boolean),
  );
  const am = new Map(ags.map((a) => [a.placementId, a]));
  const items = pls.map((p) => {
    const a = am.get(p.id);
    return {
      placementId: p.id,
      trainee: p.student.fullName,
      employer: p.employer.name,
      startDate: p.startDate,
      endDate: p.endDate,
      placementStatus: p.status,
      supervisorName: p.supervisorName,
      agreement: a ? shape(a, p, who) : null,
      startsInDays: Math.ceil((p.startDate.getTime() - Date.now()) / 86_400_000),
    };
  });
  return {
    items,
    canWork: ATT_WORK.includes(actor.role as never),
    canSignCollege: ATT_SIGN_COLLEGE.includes(actor.role as never),
    limits: { minHours: R.MIN_HOURS, maxHours: R.MAX_HOURS, maxStipend: R.MAX_STIPEND },
    tally: {
      without: items.filter((i) => !i.agreement).length,
      draft: items.filter((i) => i.agreement?.status === "draft").length,
      out: items.filter((i) => i.agreement?.status === "sent").length,
      signed: items.filter((i) => i.agreement?.status === "signed").length,
      startingUnsigned: items.filter((i) => i.agreement?.status !== "signed" && i.startsInDays <= 7)
        .length,
    },
  };
}
export async function save(actor: Actor, placementId: string, t: R.Terms) {
  may(ATT_WORK, actor, "Only the attachment officer drafts agreements.");
  const p = await prisma.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!p) fail(404, "That placement does not exist.");
  const terms: R.Terms = {
    ...t,
    duties: clean(t.duties),
    supervisorName: clean(t.supervisorName),
    insuranceRef: t.insuranceRef ? clean(t.insuranceRef) : null,
  };
  const bad = R.termsProblem(terms);
  if (bad) fail(400, bad);
  const ex = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (ex?.status === "signed")
    fail(409, "A signed agreement cannot be changed. Withdraw it and draft a new one.");
  if (!ex) {
    const a = await prisma.b6AttachmentAgreement.create({
      data: { placementId, ...terms, createdById: actor.id },
    });
    await audit(actor, "AGREEMENT_DRAFTED", "B6AttachmentAgreement", a.id, { placementId });
    return { id: a.id, version: 1, signaturesCleared: false };
  }
  const changed = R.termsChanged(ex as unknown as R.Terms, terms);
  const cleared = changed && ex.status === "sent";
  const a = await prisma.b6AttachmentAgreement.update({
    where: { id: ex.id },
    data: {
      ...terms,
      ...(changed ? { version: ex.version + 1 } : {}),
      ...(cleared || ex.status === "withdrawn"
        ? {
            status: "draft",
            studentSignedAt: null,
            employerSignedAt: null,
            employerSignedById: null,
            collegeSignedAt: null,
            collegeSignedById: null,
          }
        : {}),
    },
  });
  await audit(actor, "AGREEMENT_EDITED", "B6AttachmentAgreement", a.id, {
    version: a.version,
    signaturesCleared: cleared,
  });
  return { id: a.id, version: a.version, signaturesCleared: cleared };
}
export async function send(actor: Actor, placementId: string) {
  may(ATT_WORK, actor, "Only the attachment officer sends agreements.");
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a) fail(404, "Draft the agreement first.");
  if (a.status !== "draft") fail(409, `This agreement is ${a.status}.`);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    include: { student: { select: { userId: true, fullName: true } } },
  });
  if (!p) fail(404, "That placement does not exist.");
  const bad = R.readyProblem(a as unknown as R.Terms, p, new Date());
  if (bad) fail(409, bad);
  await prisma.b6AttachmentAgreement.update({ where: { id: a.id }, data: { status: "sent" } });
  await audit(actor, "AGREEMENT_SENT", "B6AttachmentAgreement", a.id, { version: a.version });
  const seats = await prisma.b6EmployerOrgUser.findMany({
    where: { employerId: p.employerId, orgRole: { in: ["owner", "manager"] }, status: "active" },
    select: { userId: true },
  });
  const legacy = await prisma.employerProfile.findMany({
    where: { employerId: p.employerId },
    select: { userId: true },
  });
  await notify(
    [p.student.userId, ...seats.map((s) => s.userId), ...legacy.map((l) => l.userId)],
    "Attachment agreement ready to sign",
    `The agreement for ${p.student.fullName}'s attachment is ready. Please read it and sign.`,
  );
  return { ok: true };
}
export async function withdraw(actor: Actor, placementId: string, reason: string) {
  may(ATT_WORK, actor, "Only the attachment officer withdraws agreements.");
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a) fail(404, "There is no agreement.");
  if (a.status === "withdrawn") fail(409, "Already withdrawn.");
  if (clean(reason).length < 10) fail(400, "Say why (10 characters or more).");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { status: true },
  });
  if (a.status === "signed" && p?.status === "active")
    fail(409, "The placement is running. End the placement instead.");
  await prisma.b6AttachmentAgreement.update({ where: { id: a.id }, data: { status: "withdrawn" } });
  await audit(actor, "AGREEMENT_WITHDRAWN", "B6AttachmentAgreement", a.id, {
    reason: clean(reason),
  });
  return { ok: true };
}
async function finish(a: { id: string; placementId: string }, actor: Actor) {
  const f = await prisma.b6AttachmentAgreement.findUnique({ where: { id: a.id } });
  if (!f) return;
  if (R.allSigned(f)) {
    await prisma.b6AttachmentAgreement.update({ where: { id: a.id }, data: { status: "signed" } });
    await audit(actor, "AGREEMENT_FULLY_SIGNED", "B6AttachmentAgreement", a.id, {});
    const to = await prisma.user.findMany({
      where: { role: "ATTACHMENT_OFFICER", isActive: true },
      select: { id: true },
    });
    await notify(
      to.map((u) => u.id),
      "Agreement signed by all",
      "The placement can now start.",
    );
  }
}
/** The student signs their own agreement. Typing the name is the signature; the student must tick that they read it. */
export async function studentSign(
  actor: Actor,
  placementId: string,
  i: { typedName: string; read: boolean },
) {
  if (actor.role !== "STUDENT") fail(403, "Only the student signs here.");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    include: { student: { select: { userId: true, fullName: true } } },
  });
  if (!p || p.student.userId !== actor.id) fail(404, "That is not your placement.");
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a) fail(404, "There is no agreement yet.");
  const bad = R.signProblem(a.status, a.studentSignedAt, "student");
  if (bad) fail(409, bad);
  if (!i.read) fail(400, "Tick that you have read the agreement.");
  if (clean(i.typedName).toLowerCase() !== clean(p.student.fullName).toLowerCase())
    fail(400, "Type your full name exactly as it appears on your student record.");
  await prisma.b6AttachmentAgreement.update({
    where: { id: a.id },
    data: { studentSignedAt: new Date() },
  });
  await audit(actor, "AGREEMENT_STUDENT_SIGNED", "B6AttachmentAgreement", a.id, {
    version: a.version,
  });
  await finish(a, actor);
  return { ok: true };
}
export async function employerSign(
  actor: Actor,
  placementId: string,
  i: { typedName: string; read: boolean },
) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat)) fail(403, "Only an owner or manager signs for the employer.");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { employerId: true },
  });
  if (!p || p.employerId !== seat.employerId) fail(404, "That placement is not yours.");
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a) fail(404, "There is no agreement yet.");
  const bad = R.signProblem(a.status, a.employerSignedAt, "employer");
  if (bad) fail(409, bad);
  if (!i.read) fail(400, "Tick that you have read the agreement.");
  if (clean(i.typedName).length < 4) fail(400, "Type your full name.");
  await prisma.b6AttachmentAgreement.update({
    where: { id: a.id },
    data: { employerSignedAt: new Date(), employerSignedById: actor.id },
  });
  await audit(actor, "AGREEMENT_EMPLOYER_SIGNED", "B6AttachmentAgreement", a.id, {
    version: a.version,
    typedName: clean(i.typedName),
  });
  await finish(a, actor);
  return { ok: true };
}
export async function collegeSign(actor: Actor, placementId: string) {
  may(ATT_SIGN_COLLEGE, actor, "Only the attachment officer or senior staff sign for the college.");
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a) fail(404, "There is no agreement.");
  const bad = R.signProblem(a.status, a.collegeSignedAt, "college") ?? R.collegeOrderProblem(a);
  if (bad) fail(409, bad);
  await prisma.b6AttachmentAgreement.update({
    where: { id: a.id },
    data: { collegeSignedAt: new Date(), collegeSignedById: actor.id },
  });
  await audit(actor, "AGREEMENT_COLLEGE_SIGNED", "B6AttachmentAgreement", a.id, {
    version: a.version,
  });
  await finish(a, actor);
  return { ok: true };
}
/** Placements waiting on the signer's side, for the student and employer screens. */
export async function mine(actor: Actor) {
  if (actor.role === "STUDENT") {
    const st = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true, fullName: true },
    });
    if (!st) return { items: [] };
    const pls = await prisma.attachmentPlacement.findMany({
      where: { studentId: st.id },
      include: { employer: { select: { name: true } } },
    });
    const ags = await prisma.b6AttachmentAgreement.findMany({
      where: { placementId: { in: pls.map((p) => p.id) }, status: { not: "draft" } },
    });
    const who = await people(
      ags.flatMap((a) => [a.employerSignedById ?? "", a.collegeSignedById ?? ""]).filter(Boolean),
    );
    return {
      items: ags.map((a) => {
        const p = pls.find((x) => x.id === a.placementId)!;
        return {
          ...shape(a, { ...p, student: { fullName: st.fullName } }, who),
          canSign: a.status === "sent" && !a.studentSignedAt,
          myName: st.fullName,
        };
      }),
    };
  }
  const seat = await seatOf(actor);
  const pls = await prisma.attachmentPlacement.findMany({
    where: { employerId: seat.employerId },
    include: { student: { select: { fullName: true } }, employer: { select: { name: true } } },
  });
  const ags = await prisma.b6AttachmentAgreement.findMany({
    where: { placementId: { in: pls.map((p) => p.id) }, status: { not: "draft" } },
  });
  const who = await people(
    ags.flatMap((a) => [a.employerSignedById ?? "", a.collegeSignedById ?? ""]).filter(Boolean),
  );
  return {
    items: ags.map((a) => ({
      ...shape(
        a,
        pls.find((x) => x.id === a.placementId),
        who,
      ),
      canSign: a.status === "sent" && !a.employerSignedAt && canActAsManager(seat),
      myName: "",
    })),
  };
}
/** Starts a placement. Refused until the agreement is signed by all three parties. */
export async function activate(actor: Actor, placementId: string) {
  may(ATT_WORK, actor, "Only the attachment officer starts a placement.");
  const p = await prisma.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!p) fail(404, "That placement does not exist.");
  if (p.status !== "pending") fail(409, `This placement is ${p.status}.`);
  const a = await prisma.b6AttachmentAgreement.findUnique({ where: { placementId } });
  if (!a || a.status !== "signed")
    fail(
      409,
      a
        ? `The agreement is not signed by ${R.missing(a).join(", ") || "everyone"} yet.`
        : "There is no agreement. Draft and send one first.",
    );
  await prisma.attachmentPlacement.update({
    where: { id: placementId },
    data: { status: "active" },
  });
  await audit(actor, "PLACEMENT_STARTED", "AttachmentPlacement", placementId, {
    agreementVersion: a.version,
  });
  return { ok: true };
}
