// B10 — registry change control. RGT-012 maker-checker, RGT-031 reason-coded immutable versions, RGT-030 historical reconciliation.
import { prisma } from "./prisma.js";
import { audit, fail, notify, personMap, type Actor } from "./b9-common.js";
import { emitPortalEvent } from "../integration/events.js";

const db = prisma as any;
export const MAKERS = ["REGISTRAR", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const CHECKERS = ["REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const VIEWERS = [
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
] as const;

export const REASONS: Record<string, { code: string; label: string }[]> = {
  deferment: [
    { code: "MEDICAL", label: "Medical" },
    { code: "FINANCIAL", label: "Financial" },
    { code: "PERSONAL", label: "Personal" },
    { code: "EMPLOYMENT", label: "Employment" },
  ],
  withdrawal: [
    { code: "TRANSFER_OUT", label: "Transferred to another institution" },
    { code: "FINANCIAL", label: "Financial" },
    { code: "DISCIPLINARY", label: "Disciplinary" },
    { code: "PERSONAL", label: "Personal" },
    { code: "NON_ATTENDANCE", label: "Non-attendance" },
  ],
  readmission: [
    { code: "DEFERMENT_ENDED", label: "Deferment ended" },
    { code: "APPEAL_GRANTED", label: "Appeal granted" },
    { code: "FEES_CLEARED", label: "Fees cleared" },
  ],
  transfer: [
    { code: "PROGRAMME_CHANGE", label: "Programme change" },
    { code: "CAMPUS_CHANGE", label: "Campus change" },
    { code: "INTAKE_CHANGE", label: "Intake change" },
  ],
  exemption: [
    { code: "PRIOR_LEARNING", label: "Prior learning" },
    { code: "CREDIT_TRANSFER", label: "Credit transfer" },
  ],
  correction: [
    { code: "DATA_ENTRY_ERROR", label: "Data-entry error" },
    { code: "LEGAL_NAME_CHANGE", label: "Legal name change" },
    { code: "STUDENT_REQUEST", label: "Student request" },
  ],
};
export const CORRECTABLE: Record<string, string> = {
  fullName: "Full name",
  intake: "Intake",
  studyMode: "Study mode",
  emergencyContactName: "Emergency contact name",
  emergencyContactPhone: "Emergency contact phone",
};
const STATUS_OF: Record<string, string> = {
  deferment: "ON_LEAVE",
  withdrawal: "WITHDRAWN",
  readmission: "ACTIVE",
};

const snap = (s: any) => ({
  studentNumber: s.studentNumber,
  fullName: s.fullName,
  programmeId: s.programmeId,
  intake: s.intake,
  studyMode: s.studyMode,
  academicStatus: s.academicStatus,
  emergencyContactName: s.emergencyContactName ?? null,
  emergencyContactPhone: s.emergencyContactPhone ?? null,
});

export async function catalogue() {
  return { reasons: REASONS, fields: CORRECTABLE };
}
export async function students() {
  return (
    await db.student.findMany({
      select: { id: true, fullName: true, studentNumber: true, academicStatus: true },
      orderBy: { fullName: "asc" },
    })
  ).map((s: any) => ({
    id: s.id,
    name: s.fullName,
    number: s.studentNumber,
    status: s.academicStatus,
  }));
}

export async function request(
  actor: Actor,
  b: {
    studentId: string;
    type: string;
    reasonCode: string;
    reasonNote?: string;
    detail: string;
    effectiveDate: string;
    field?: string;
    newValue?: string;
  },
) {
  if (!REASONS[b.type]) fail(400, "Choose the type of change.");
  if (!REASONS[b.type].some((r) => r.code === b.reasonCode))
    fail(400, "Choose a reason from the list for this type of change.");
  if ((b.detail ?? "").trim().length < 3) fail(400, "Say briefly what is changing.");
  const eff = new Date(b.effectiveDate);
  if (Number.isNaN(eff.getTime())) fail(400, "Enter the effective date.");
  const s = await db.student.findUnique({ where: { id: b.studentId } });
  if (!s) fail(404, "Learner not found.");
  let field: string | null = null,
    nv: string | null = null;
  if (b.type === "correction") {
    if (!b.field || !CORRECTABLE[b.field]) fail(400, "Choose which detail to correct.");
    nv = String(b.newValue ?? "").trim();
    if (!nv) fail(400, "Enter the corrected value.");
    if (String(s[b.field] ?? "") === nv) fail(409, "That is already the recorded value.");
    field = b.field;
  } else {
    const target = STATUS_OF[b.type];
    if (target && s.academicStatus === target)
      fail(409, `The learner is already ${target.replace("_", " ").toLowerCase()}.`);
    if (
      b.type === "readmission" &&
      !["ON_LEAVE", "WITHDRAWN", "SUSPENDED", "EXCLUDED"].includes(s.academicStatus)
    )
      fail(409, "Only a learner who is not active can be readmitted.");
    if (
      (b.type === "deferment" || b.type === "withdrawal") &&
      ["WITHDRAWN", "GRADUATED", "EXCLUDED"].includes(s.academicStatus)
    )
      fail(409, "This learner's status does not allow that change.");
  }
  if (
    await db.b10RecordChangeRequest.findFirst({
      where: { studentId: b.studentId, status: "pending" },
    })
  )
    fail(409, "This learner already has a change waiting for approval.");
  const r = await db.b10RecordChangeRequest.create({
    data: {
      studentId: b.studentId,
      type: b.type,
      detail: b.detail.trim(),
      effectiveDate: eff,
      reasonCode: b.reasonCode,
      reasonNote: (b.reasonNote ?? "").trim(),
      field,
      newValue: nv,
      requestedById: actor.id,
    },
  });
  const checkers = await db.user.findMany({
    where: { role: { in: [...CHECKERS] }, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    checkers.map((u: any) => u.id),
    "Record change needs approval",
    `${s.fullName}: ${b.type} (${b.reasonCode})`,
  );
  await audit(actor, "b10.record-change-request", r.id, { studentId: b.studentId, type: b.type });
  return { id: r.id };
}

export async function list(status?: string) {
  const rows = await db.b10RecordChangeRequest.findMany({
    where:
      status === "pending"
        ? { status: "pending" }
        : status === "decided"
          ? { status: { not: "pending" } }
          : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const st = await db.student.findMany({
    where: { id: { in: rows.map((r: any) => r.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const sN = new Map<string, any>(st.map((s: any) => [s.id, s]));
  const who = await personMap([
    ...rows.map((r: any) => r.requestedById),
    ...rows.map((r: any) => r.decidedById).filter(Boolean),
  ]);
  return rows.map((r: any) => ({
    id: r.id,
    student: sN.get(r.studentId)?.fullName ?? "",
    number: sN.get(r.studentId)?.studentNumber ?? "",
    type: r.type,
    detail: r.detail,
    effectiveDate: r.effectiveDate,
    reason: REASONS[r.type]?.find((x) => x.code === r.reasonCode)?.label ?? r.reasonCode,
    reasonCode: r.reasonCode,
    reasonNote: r.reasonNote,
    field: r.field ? CORRECTABLE[r.field] : null,
    newValue: r.newValue,
    status: r.status,
    requestedBy: who.get(r.requestedById)?.name ?? "",
    requestedById: r.requestedById,
    decidedBy: r.decidedById ? (who.get(r.decidedById)?.name ?? "") : "",
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
  }));
}

async function writeVersion(
  tx: any,
  studentId: string,
  student: any,
  reasonCode: string,
  requestId: string | null,
  by: string,
) {
  const last = await tx.b10RecordVersion.findFirst({
    where: { studentId },
    orderBy: { version: "desc" },
  });
  return tx.b10RecordVersion.create({
    data: {
      studentId,
      version: (last?.version ?? 0) + 1,
      snapshot: snap(student),
      reasonCode,
      requestId,
      createdById: by,
    },
  });
}

export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  const r = await db.b10RecordChangeRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Change request not found.");
  if (r.status !== "pending") fail(409, `This request was already ${r.status}.`);
  if (r.requestedById === actor.id)
    fail(403, "You asked for this change, so someone else must approve it.");
  if (!approve && note.trim().length < 10)
    fail(400, "Say why you are rejecting it (10+ characters).");
  if (!approve) {
    await db.b10RecordChangeRequest.update({
      where: { id },
      data: {
        status: "rejected",
        decidedById: actor.id,
        decidedAt: new Date(),
        decisionNote: note.trim(),
      },
    });
    await notify([r.requestedById], "Record change rejected", note.trim().slice(0, 200));
    await audit(actor, "b10.record-change-reject", id, {});
    return { status: "rejected" };
  }
  const s = await db.student.findUnique({ where: { id: r.studentId } });
  if (r.type === "correction" && String(s[r.field] ?? "") === r.newValue)
    fail(409, "The record already has that value.");
  const out = await prisma
    .$transaction(async (tx: any) => {
      const claimed = await tx.b10RecordChangeRequest.updateMany({
        where: { id, status: "pending" },
        data: {
          status: "applied",
          decidedById: actor.id,
          decidedAt: new Date(),
          decisionNote: note.trim(),
        },
      });
      if (claimed.count === 0)
        throw Object.assign(new Error("Someone else just decided this request."), { status: 409 });
      if (!(await tx.b10RecordVersion.findFirst({ where: { studentId: r.studentId } })))
        await writeVersion(tx, r.studentId, s, "BASELINE", null, actor.id);
      const change = await tx.academicRecordChange.create({
        data: {
          studentId: r.studentId,
          type: r.type === "correction" ? "transfer" : r.type,
          detail: `[${r.reasonCode}] ${r.detail}`,
          effectiveDate: r.effectiveDate,
          approvedById: actor.id,
        },
      });
      const data: any =
        r.type === "correction"
          ? { [r.field]: r.newValue }
          : STATUS_OF[r.type]
            ? { academicStatus: STATUS_OF[r.type] }
            : {};
      const after = Object.keys(data).length
        ? await tx.student.update({ where: { id: r.studentId }, data })
        : s;
      const v = await writeVersion(tx, r.studentId, after, r.reasonCode, id, actor.id);
      await tx.b10RecordChangeRequest.update({ where: { id }, data: { changeId: change.id } });
      return { version: v.version, newStatus: data.academicStatus as string | undefined };
    })
    .catch((e: any) => {
      if (e.status) fail(e.status, e.message);
      throw e;
    });
  if (out.newStatus)
    emitPortalEvent({
      eventType: "student.status_changed",
      entityType: "Student",
      entityId: r.studentId,
      payload: {
        portalStudentId: r.studentId,
        status: out.newStatus === "ACTIVE" ? "ACTIVE" : "SUSPENDED",
      },
    }).catch(() => null);
  await notify([r.requestedById], "Record change approved", `Applied as version ${out.version}.`);
  await audit(actor, `RECORD_CHANGE_${String(r.type).toUpperCase()}`, r.studentId, {
    requestId: id,
    version: out.version,
  });
  return { status: "applied", version: out.version };
}

export async function versions(studentId: string) {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { id: true } });
  if (!s) fail(404, "Learner not found.");
  const rows = await db.b10RecordVersion.findMany({
    where: { studentId },
    orderBy: { version: "asc" },
  });
  const who = await personMap(rows.map((r: any) => r.createdById));
  return rows.map((r: any, i: number) => {
    const prev = i ? rows[i - 1].snapshot : null;
    const cur = r.snapshot;
    return {
      id: r.id,
      version: r.version,
      reasonCode: r.reasonCode,
      by: who.get(r.createdById)?.name ?? "",
      at: r.createdAt,
      requestId: r.requestId,
      snapshot: cur,
      changed: prev
        ? Object.keys(cur)
            .filter((k) => String(cur[k]) !== String(prev[k]))
            .map((k) => ({ field: k, from: prev[k], to: cur[k] }))
        : [],
    };
  });
}

// ---- RGT-030 reconciliation: compare the live student record with its own history
export async function reconcile() {
  const students = await db.student.findMany({
    select: {
      id: true,
      fullName: true,
      studentNumber: true,
      programmeId: true,
      academicStatus: true,
      intake: true,
      studyMode: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
    },
  });
  const ids = students.map((s: any) => s.id);
  const changes = await db.academicRecordChange.findMany({
    where: { studentId: { in: ids }, type: { in: ["deferment", "withdrawal", "readmission"] } },
    orderBy: { effectiveDate: "asc" },
  });
  const vers = await db.b10RecordVersion.findMany({
    where: { studentId: { in: ids } },
    orderBy: { version: "asc" },
  });
  const enr = await db.enrollment.findMany({
    where: { studentId: { in: ids }, status: "in_progress" },
    select: { studentId: true, unitId: true },
  });
  const units = await db.unit.findMany({
    where: { id: { in: [...new Set(enr.map((e: any) => e.unitId))] as string[] } },
    select: { id: true, programmeId: true, code: true },
  });
  const uOf = new Map<string, any>(units.map((u: any) => [u.id, u]));
  const done = new Map<string, any>(
    (await db.b10Reconciliation.findMany()).map((x: any) => [x.key, x]),
  );
  const out: any[] = [];
  const push = (kind: string, s: any, detail: string, extra = "") => {
    const key = `${kind}:${s.id}${extra}`;
    const d = done.get(key);
    out.push({
      key,
      kind,
      studentId: s.id,
      student: s.fullName,
      number: s.studentNumber,
      detail,
      resolved: !!d,
      resolution: d?.resolution ?? null,
      resolutionNote: d?.note ?? "",
    });
  };
  for (const s of students) {
    const mine = changes.filter((c: any) => c.studentId === s.id);
    const last = mine[mine.length - 1];
    if (last) {
      const implied = STATUS_OF[last.type];
      if (implied && implied !== s.academicStatus)
        push(
          "status_drift",
          s,
          `The last ${last.type} on record implies ${implied.replace("_", " ")}, but the learner is ${s.academicStatus.replace("_", " ")}.`,
          `:${last.id}`,
        );
    }
    const live = enr.filter((e: any) => e.studentId === s.id);
    if (["WITHDRAWN", "GRADUATED", "EXCLUDED"].includes(s.academicStatus) && live.length)
      push(
        "inactive_with_enrolments",
        s,
        `${s.academicStatus} but still enrolled in ${live.length} unit${live.length === 1 ? "" : "s"}.`,
      );
    const bad = live.filter(
      (e: any) => uOf.get(e.unitId) && uOf.get(e.unitId).programmeId !== s.programmeId,
    );
    if (bad.length)
      push(
        "programme_mismatch",
        s,
        `Enrolled in ${bad.map((e: any) => uOf.get(e.unitId).code).join(", ")} which belong to a different programme.`,
      );
    const v = vers.filter((x: any) => x.studentId === s.id);
    const lv = v[v.length - 1];
    if (lv) {
      const cur = snap(s);
      const diff = Object.keys(cur).filter(
        (k) => String((cur as any)[k]) !== String(lv.snapshot[k]),
      );
      if (diff.length)
        push(
          "unversioned_edit",
          s,
          `The live record differs from version ${lv.version} in: ${diff.join(", ")}. It was changed outside change control.`,
          `:v${lv.version}:${diff.join("+")}`,
        );
    }
  }
  return { checked: students.length, open: out.filter((x) => !x.resolved).length, rows: out };
}
export async function resolve(actor: Actor, key: string, resolution: string, note: string) {
  const cur = (await reconcile()).rows.find((r) => r.key === key);
  if (!cur) fail(404, "That discrepancy no longer exists.");
  if (cur.resolved) fail(409, "Already resolved.");
  if (!["accepted_as_is", "baselined"].includes(resolution))
    fail(400, "Choose how it was resolved.");
  if (resolution === "accepted_as_is" && note.trim().length < 10)
    fail(400, "Say why the record is correct as it is (10+ characters).");
  if (resolution === "baselined") {
    if (cur.kind !== "unversioned_edit")
      fail(400, "Only an out-of-process edit can be baselined as a new version.");
    const s = await db.student.findUnique({ where: { id: cur.studentId } });
    await prisma.$transaction(async (tx: any) => {
      await writeVersion(tx, cur.studentId, s, "RECONCILED", null, actor.id);
    });
  }
  await db.b10Reconciliation.create({
    data: {
      key,
      kind: cur.kind,
      studentId: cur.studentId,
      resolution,
      note: note.trim(),
      resolvedById: actor.id,
    },
  });
  await audit(actor, "b10.reconcile", key, { resolution });
  return { ok: true };
}
