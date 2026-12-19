// B10 — employer desk. Rows: EMP-001 organisation profile, EMP-002 competency verification, EMP-004 supervisor assignments,
// EMP-005 trainee progress, EMP-007 attachment verification. Every read and write is bound to the signed-in employer's own organisation.
import { prisma } from "./prisma.js";
import { audit, fail, notify, type Actor } from "./b9-common.js";

const db = prisma as any;

async function employerOf(actor: Actor) {
  const p = await db.employerProfile.findUnique({
    where: { userId: actor.id },
    include: { employer: true },
  });
  if (!p) fail(403, "This account is not linked to an employer organisation.");
  return p.employer as {
    id: string;
    name: string;
    sector: string | null;
    location: string | null;
    contactEmail: string | null;
  };
}
async function ownPlacement(employerId: string, placementId: string) {
  const pl = await db.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!pl || pl.employerId !== employerId)
    fail(404, "That placement is not with your organisation.");
  return pl;
}
const word = (v: unknown, n: number, msg: string) => {
  const s = String(v ?? "").trim();
  if (s.length < n) fail(400, msg);
  return s;
};

// ---- EMP-001
export async function getOrg(actor: Actor) {
  const e = await employerOf(actor);
  const o = (await db.b10EmployerOrg.findUnique({ where: { employerId: e.id } })) ?? {};
  return {
    name: e.name,
    sector: e.sector ?? "",
    location: e.location ?? "",
    contactEmail: e.contactEmail ?? "",
    registrationNo: o.registrationNo ?? "",
    website: o.website ?? "",
    contactName: o.contactName ?? "",
    contactPhone: o.contactPhone ?? "",
    address: o.address ?? "",
    about: o.about ?? "",
    updatedAt: o.updatedAt ?? null,
  };
}
export async function saveOrg(actor: Actor, b: Record<string, string>) {
  const e = await employerOf(actor);
  const name = word(b.name, 2, "Enter the organisation name.");
  const email = String(b.contactEmail ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Enter a valid contact email address.");
  const site = String(b.website ?? "").trim();
  if (site && !/^https?:\/\/[^\s]+\.[^\s]+$/.test(site))
    fail(400, "The website must start with http:// or https://.");
  const phone = String(b.contactPhone ?? "").trim();
  if (phone && !/^[+0-9][0-9 ()-]{6,}$/.test(phone)) fail(400, "Enter a valid phone number.");
  await db.employer.update({
    where: { id: e.id },
    data: {
      name,
      sector: String(b.sector ?? "").trim() || null,
      location: String(b.location ?? "").trim() || null,
      contactEmail: email,
    },
  });
  const data = {
    registrationNo: String(b.registrationNo ?? "").trim(),
    website: site,
    contactName: String(b.contactName ?? "").trim(),
    contactPhone: phone,
    address: String(b.address ?? "").trim(),
    about: String(b.about ?? "").trim(),
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  await db.b10EmployerOrg.upsert({
    where: { employerId: e.id },
    update: data,
    create: { employerId: e.id, ...data },
  });
  await audit(actor, "b10.employer-profile", e.id, {});
  return getOrg(actor);
}

// ---- EMP-004
export async function supervisors(actor: Actor) {
  const e = await employerOf(actor);
  const list = await db.b10Supervisor.findMany({
    where: { employerId: e.id },
    orderBy: { name: "asc" },
  });
  const asg = await db.b10SupervisorAssignment.findMany({
    where: { supervisorId: { in: list.map((s: any) => s.id) }, endedAt: null },
  });
  return list.map((s: any) => ({
    id: s.id,
    name: s.name,
    email: s.email,
    phone: s.phone,
    jobTitle: s.jobTitle,
    active: s.active,
    trainees: asg.filter((a: any) => a.supervisorId === s.id).length,
  }));
}
export async function addSupervisor(actor: Actor, b: Record<string, string>) {
  const e = await employerOf(actor);
  const name = word(b.name, 3, "Enter the supervisor's full name.");
  const email = String(b.email ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Enter a valid email address.");
  if (await db.b10Supervisor.findFirst({ where: { employerId: e.id, email, active: true } }))
    fail(409, "A supervisor with that email already exists.");
  const s = await db.b10Supervisor.create({
    data: {
      employerId: e.id,
      name,
      email,
      phone: String(b.phone ?? "").trim(),
      jobTitle: String(b.jobTitle ?? "").trim(),
    },
  });
  await audit(actor, "b10.supervisor-add", s.id, {});
  return { id: s.id };
}
export async function retireSupervisor(actor: Actor, id: string) {
  const e = await employerOf(actor);
  const s = await db.b10Supervisor.findUnique({ where: { id } });
  if (!s || s.employerId !== e.id) fail(404, "Supervisor not found.");
  if (await db.b10SupervisorAssignment.count({ where: { supervisorId: id, endedAt: null } }))
    fail(409, "Move this supervisor's trainees to someone else first.");
  await db.b10Supervisor.update({ where: { id }, data: { active: false } });
  return { ok: true };
}
export async function assignSupervisor(actor: Actor, placementId: string, supervisorId: string) {
  const e = await employerOf(actor);
  const pl = await ownPlacement(e.id, placementId);
  if (!["pending", "active"].includes(pl.status))
    fail(409, "Supervisors can only be assigned to pending or active placements.");
  const s = await db.b10Supervisor.findUnique({ where: { id: supervisorId } });
  if (!s || s.employerId !== e.id || !s.active) fail(404, "Pick one of your active supervisors.");
  const cur = await db.b10SupervisorAssignment.findFirst({ where: { placementId, endedAt: null } });
  if (cur?.supervisorId === supervisorId)
    fail(409, "That supervisor already supervises this trainee.");
  if (cur)
    await db.b10SupervisorAssignment.update({
      where: { id: cur.id },
      data: { endedAt: new Date() },
    });
  await db.b10SupervisorAssignment.create({
    data: { placementId, supervisorId, assignedById: actor.id },
  });
  await db.attachmentPlacement.update({
    where: { id: placementId },
    data: { supervisorName: s.name },
  });
  const st = await db.student.findUnique({ where: { id: pl.studentId }, select: { userId: true } });
  await notify(
    [st?.userId],
    "Attachment supervisor assigned",
    `${s.name} will supervise your attachment.`,
  );
  await audit(actor, "b10.supervisor-assign", placementId, { supervisorId });
  return { ok: true };
}

// ---- EMP-005: trainee progress (only people placed with this employer; no grades or personal records)
export async function trainees(actor: Actor) {
  const e = await employerOf(actor);
  const pls = await db.attachmentPlacement.findMany({
    where: { employerId: e.id },
    orderBy: { startDate: "desc" },
  });
  const studs = await db.student.findMany({
    where: { id: { in: pls.map((p: any) => p.studentId) } },
    select: { id: true, fullName: true, programmeId: true },
  });
  const progs = await db.programme.findMany({
    where: { id: { in: studs.map((s: any) => s.programmeId) } },
    select: { id: true, name: true },
  });
  const logs = await db.logbookEntry.findMany({
    where: { placementId: { in: pls.map((p: any) => p.id) } },
    orderBy: { weekNumber: "asc" },
  });
  const recs = await db.competencyRecord.findMany({
    where: { studentId: { in: studs.map((s: any) => s.id) } },
    include: { competency: { select: { name: true } } },
  });
  const ver = await db.b10AttachmentVerification.findMany({
    where: { placementId: { in: pls.map((p: any) => p.id) } },
  });
  const sup = await db.b10SupervisorAssignment.findMany({
    where: { placementId: { in: pls.map((p: any) => p.id) }, endedAt: null },
  });
  const supN = new Map<string, any>(
    (
      await db.b10Supervisor.findMany({
        where: { id: { in: sup.map((a: any) => a.supervisorId) } },
      })
    ).map((s: any) => [s.id, s]),
  );
  const sOf = new Map<string, any>(studs.map((s: any) => [s.id, s])),
    pN = new Map<string, string>(progs.map((p: any) => [p.id, p.name]));
  return pls.map((p: any) => {
    const st = sOf.get(p.studentId);
    const my = logs.filter((l: any) => l.placementId === p.id);
    const totalWeeks = Math.max(
      1,
      Math.ceil((p.endDate.getTime() - p.startDate.getTime()) / (7 * 86400000)),
    );
    const v = ver.find((x: any) => x.placementId === p.id);
    const asg = sup.find((a: any) => a.placementId === p.id);
    return {
      placementId: p.id,
      student: st?.fullName ?? "",
      programme: pN.get(st?.programmeId) ?? "",
      status: p.status,
      start: p.startDate,
      end: p.endDate,
      supervisor: p.supervisorName ?? "",
      supervisorId: asg?.supervisorId ?? null,
      supervisorEmail: asg ? (supN.get(asg.supervisorId)?.email ?? "") : "",
      totalWeeks,
      logbook: {
        submitted: my.length,
        signedOff: my.filter((l: any) => l.supervisorSignOff).length,
        entries: my.map((l: any) => ({
          id: l.id,
          week: l.weekNumber,
          summary: l.summary,
          signedOff: l.supervisorSignOff,
        })),
      },
      competencies: recs
        .filter((r: any) => r.studentId === p.studentId)
        .map((r: any) => ({
          id: r.id,
          name: r.competency.name,
          level: r.level,
          verifiedByYou: r.industryVerifiedByEmployerId === e.id,
          verifiedByOther:
            !!r.industryVerifiedByEmployerId && r.industryVerifiedByEmployerId !== e.id,
        })),
      verification: v
        ? { outcome: v.outcome, weeks: v.weeksCompleted, at: v.createdAt, comment: v.comment }
        : null,
    };
  });
}
export async function signOff(actor: Actor, entryId: string) {
  const e = await employerOf(actor);
  const le = await db.logbookEntry.findUnique({ where: { id: entryId } });
  if (!le) fail(404, "Logbook entry not found.");
  await ownPlacement(e.id, le.placementId);
  if (le.supervisorSignOff) fail(409, "Already signed off.");
  await db.logbookEntry.update({ where: { id: entryId }, data: { supervisorSignOff: true } });
  await audit(actor, "b10.logbook-signoff", entryId, {});
  return { ok: true };
}

// ---- EMP-002: competency verification queue (uses the same rule as PATCH /competency/records/:id/industry-verify)
export async function verifyCompetency(actor: Actor, recordId: string) {
  const { industryVerify } = await import("./curriculum-coverage-db.js");
  try {
    await (industryVerify as any)(actor, recordId);
  } catch (e: any) {
    fail(e.status ?? 400, e.message);
  }
  return { ok: true };
}

// ---- EMP-007: attachment verification
export async function verifyAttachment(
  actor: Actor,
  placementId: string,
  b: { outcome: string; startConfirmed: boolean; endConfirmed: boolean; comment?: string },
) {
  const e = await employerOf(actor);
  const pl = await ownPlacement(e.id, placementId);
  if (!["verified", "disputed"].includes(b.outcome)) fail(400, "Choose verified or disputed.");
  if (!["active", "completed"].includes(pl.status))
    fail(409, "Only an active or completed placement can be verified.");
  if (await db.b10AttachmentVerification.findUnique({ where: { placementId } }))
    fail(409, "This placement has already been verified.");
  const logs = await db.logbookEntry.findMany({ where: { placementId } });
  if (!logs.length) fail(409, "There are no logbook entries to verify yet.");
  if (b.outcome === "verified") {
    if (!b.startConfirmed || !b.endConfirmed)
      fail(400, "Confirm both the start and end dates, or choose Disputed.");
    if (logs.some((l: any) => !l.supervisorSignOff))
      fail(409, "Sign off every logbook week before verifying the attachment.");
  } else if ((b.comment ?? "").trim().length < 10) fail(400, "Say what is wrong (10+ characters).");
  const v = await db.b10AttachmentVerification.create({
    data: {
      placementId,
      employerId: e.id,
      verifiedById: actor.id,
      outcome: b.outcome,
      startConfirmed: !!b.startConfirmed,
      endConfirmed: !!b.endConfirmed,
      weeksCompleted: logs.length,
      comment: (b.comment ?? "").trim(),
    },
  });
  const staff = await db.user.findMany({
    where: { role: "ATTACHMENT_OFFICER", isActive: true },
    select: { id: true },
  });
  await notify(
    staff.map((u: any) => u.id),
    b.outcome === "verified"
      ? "Attachment verified by employer"
      : "Attachment disputed by employer",
    `${e.name}: ${(b.comment ?? "").slice(0, 160)}`,
  );
  await audit(actor, "b10.attachment-verify", v.id, { placementId, outcome: b.outcome });
  return { id: v.id };
}
