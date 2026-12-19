// B6 ATT-015 attachment-evidence retention and CNL-012 counselling case retention and closure.
// A policy sets how long records are kept after an anchor date. Records past that date are listed with the reasons any must stay (open incidents, open follow-ups,
// approved DPR-033 exceptions, legal holds). The officer proposes disposal of the eligible ones, the Principal approves, and the officer executes within 30 days.
// Held items are re-checked at execution. Execution writes a deletion-evidence record (DPR-030) with a digest of what was removed.
// RESTRICTED-COUNSELLING: proposals, audit entries and notifications carry case references and counts only, never names or content.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { heldClasses } from "./b4-dpr-service.js";
import * as R from "./b6-ret-rules.js";

export const ATT_ROLES = ["ATTACHMENT_OFFICER", "SUPER_ADMIN"] as const;
export const ATT_VIEW = [
  ...ATT_ROLES,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "AUDITOR",
  "QA_OFFICER",
] as const;
export const POLICY_SETTERS = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"] as const;
export const CNL_ROLES = ["COUNSELLOR"] as const;
export const CNL_VIEW = ["COUNSELLOR", "PRINCIPAL"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const viewFor = (area: string) => (area === "counselling_case" ? CNL_VIEW : ATT_VIEW);
const opFor = (area: string) => (area === "counselling_case" ? CNL_ROLES : ATT_ROLES);
function mayView(a: Actor, area: string) {
  if (!isIn(viewFor(area), a.role))
    fail(
      403,
      area === "counselling_case"
        ? "Counselling records are restricted to the counsellor."
        : "Not available for your role.",
    );
}

async function policyMap() {
  const rows = await prisma.b6RetentionPolicy.findMany();
  return new Map(
    R.AREAS.map((a) => {
      const r = rows.find((x) => x.area === a.id);
      return [
        a.id,
        {
          area: a.id,
          label: a.label,
          anchor: a.anchor,
          periodMonths: r?.periodMonths ?? a.defaultMonths,
          basis: r?.basis ?? a.basis,
          configured: !!r,
        },
      ];
    }),
  );
}
export async function policies(actor: Actor) {
  if (!isIn([...ATT_VIEW, "COUNSELLOR"], actor.role)) fail(403, "Not available for your role.");
  const m = await policyMap();
  return {
    items: [...m.values()].filter(
      (p) => p.area !== "counselling_case" || isIn(CNL_VIEW, actor.role),
    ),
    canSet: isIn(POLICY_SETTERS, actor.role),
    ranges: R.AREAS.map((a) => ({ area: a.id, min: a.minMonths, max: a.maxMonths })),
  };
}
export async function setPolicy(actor: Actor, area: string, months: number, basis: string) {
  if (!isIn(POLICY_SETTERS, actor.role))
    fail(403, "Only the Principal, Deputy Principal or Registrar sets a retention period.");
  if (area === "counselling_case" && actor.role === "REGISTRAR")
    fail(403, "The Registrar does not set counselling retention.");
  const bad = R.policyProblem(area, months, basis);
  if (bad) fail(400, bad);
  await prisma.b6RetentionPolicy.upsert({
    where: { area },
    create: {
      area,
      periodMonths: months,
      anchor: R.areaOf(area)!.anchor,
      basis: basis.trim(),
      setById: actor.id,
      approvedById: actor.id,
    },
    update: {
      periodMonths: months,
      basis: basis.trim(),
      setById: actor.id,
      approvedById: actor.id,
    },
  });
  await audit(actor, "RETENTION_POLICY_SET", "B6RetentionPolicy", area, { months });
  return { ok: true };
}
async function holdState(area: string) {
  const cls = R.areaOf(area)!.heldClass;
  const [dpr, holds] = await Promise.all([
    heldClasses(),
    prisma.legalHold.findMany({
      where: { releasedAt: null, recordClass: cls },
      select: { reference: true },
    }),
  ]);
  return {
    classHeld:
      dpr.includes(cls) ||
      holds.some((h) => h.reference === "*" || h.reference.toLowerCase() === "all"),
    refs: new Set(holds.map((h) => h.reference)),
  };
}

// ===== ATT-015
export async function attachmentDue(actor: Actor) {
  mayView(actor, "attachment_evidence");
  const now = new Date();
  const pol = (await policyMap()).get("attachment_evidence")!;
  const cutoff = R.addMonths(now, -pol.periodMonths);
  const pls = await prisma.attachmentPlacement.findMany({
    where: { status: { in: ["completed", "terminated"] }, endDate: { lte: cutoff } },
    orderBy: { endDate: "asc" },
    take: 400,
    select: {
      id: true,
      endDate: true,
      status: true,
      student: { select: { fullName: true, studentNumber: true } },
      employer: { select: { name: true } },
      _count: { select: { logbookEntries: true } },
    },
  });
  const ids = pls.map((p) => p.id);
  const [incs, visits, completion, open, hold] = await Promise.all([
    prisma.attachmentIncident.findMany({
      where: { placementId: { in: ids } },
      select: { placementId: true, status: true, description: true },
    }),
    prisma.attachmentVisit.findMany({
      where: { placementId: { in: ids } },
      select: { placementId: true, followUpBy: true, followUpDone: true },
    }),
    prisma.b6CompletionConfirmation.findMany({
      where: { placementId: { in: ids } },
      select: { placementId: true, status: true },
    }),
    prisma.b6DisposalProposal.findMany({
      where: { area: "attachment_evidence", status: { in: ["proposed", "approved"] } },
      select: { items: true },
    }),
    holdState("attachment_evidence"),
  ]);
  const queued = new Set(open.flatMap((o) => (o.items as { id: string }[]).map((i) => i.id)));
  const items = pls
    .map((p) => {
      const blocks = R.attachmentBlocks({
        openIncidents: incs.filter(
          (i) => i.placementId === p.id && ["reported", "escalated"].includes(i.status),
        ).length,
        openFollowUps: visits.filter(
          (v) => v.placementId === p.id && v.followUpBy && !v.followUpDone,
        ).length,
        classHeld: hold.classHeld,
        placementHold: hold.refs.has(p.id),
        completionQueried: completion.some((c) => c.placementId === p.id && c.status === "queried"),
      });
      const left =
        incs.filter((i) => i.placementId === p.id && !i.description.startsWith("[disposed"))
          .length +
        p._count.logbookEntries +
        visits.filter((v) => v.placementId === p.id).length;
      return {
        id: p.id,
        student: p.student.fullName,
        studentNumber: p.student.studentNumber,
        employer: p.employer.name,
        endedOn: p.endDate,
        dueOn: R.dueOn(p.endDate, pol.periodMonths),
        logbookEntries: p._count.logbookEntries,
        visits: visits.filter((v) => v.placementId === p.id).length,
        incidents: incs.filter((i) => i.placementId === p.id).length,
        blocks,
        queued: queued.has(p.id),
        hasEvidence: left > 0,
      };
    })
    .filter((i) => i.hasEvidence);
  return {
    policy: pol,
    items,
    tally: {
      eligible: items.filter((i) => !i.blocks.length && !i.queued).length,
      blocked: items.filter((i) => i.blocks.length).length,
      queued: items.filter((i) => i.queued).length,
    },
  };
}
async function nextCode(area: string) {
  const now = new Date();
  const n =
    (await prisma.b6DisposalProposal.count({
      where: { area, createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  return R.proposalCode(area, n, now);
}
export async function attachmentPropose(actor: Actor, placementIds: string[], note: string) {
  if (!isIn(ATT_ROLES, actor.role)) fail(403, "Only the attachment officer proposes disposal.");
  if (!placementIds.length) fail(400, "Tick at least one placement.");
  if (note.trim().length < 20)
    fail(400, "Say why these are being proposed, in at least 20 characters.");
  const due = await attachmentDue({ ...actor, role: "SUPER_ADMIN" });
  const pick = due.items.filter((i) => placementIds.includes(i.id));
  if (pick.length !== placementIds.length)
    fail(400, "One of the placements is not past its retention date.");
  const bad = pick.find((i) => i.queued);
  if (bad) fail(409, `${bad.student} is already in an open proposal.`);
  const ok = pick.filter((i) => !i.blocks.length);
  if (!ok.length)
    fail(409, "Every ticked placement has a reason to keep it. See the reasons in the list.");
  const row = await prisma.b6DisposalProposal.create({
    data: {
      code: await nextCode("attachment_evidence"),
      area: "attachment_evidence",
      items: ok.map((i) => ({
        id: i.id,
        label: `${i.student} (${i.studentNumber}) at ${i.employer}`,
        reason: `ended ${i.endedOn.toISOString().slice(0, 10)}, ${due.policy.periodMonths} months passed`,
      })) as never,
      heldItems: pick
        .filter((i) => i.blocks.length)
        .map((i) => ({ id: i.id, label: i.student, why: i.blocks.join("; ") })) as never,
      note: note.trim(),
      proposedById: actor.id,
    },
  });
  await audit(actor, "ATTACHMENT_DISPOSAL_PROPOSED", "B6DisposalProposal", row.id, {
    code: row.code,
    items: ok.length,
  });
  const pr = await prisma.user.findMany({
    where: { role: "PRINCIPAL", isActive: true },
    select: { id: true },
  });
  await notify(
    pr.map((p) => p.id),
    `Disposal proposal ${row.code}`,
    `${ok.length} placement record sets are proposed for disposal.`,
  );
  return { id: row.id, code: row.code, proposed: ok.length, leftOut: pick.length - ok.length };
}

// ===== CNL-012
export async function counsellingClosures(actor: Actor) {
  if (!isIn(["COUNSELLOR"], actor.role))
    fail(403, "Counselling records are restricted to the counsellor.");
  const reqs = await prisma.counsellingRequest.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true,
      status: true,
      scheduledAt: true,
      closedAt: true,
      createdAt: true,
      preferredMode: true,
    },
  });
  const cl = await prisma.b6CounsellingClosure.findMany({
    where: { requestId: { in: reqs.map((r) => r.id) } },
  });
  const cm = new Map(cl.map((c) => [c.requestId, c]));
  const items = reqs.map((r) => {
    const c = cm.get(r.id);
    return {
      id: r.id,
      ref: R.caseLabel(r.id, r.closedAt),
      status: r.status,
      openedAt: r.createdAt,
      scheduledAt: r.scheduledAt,
      closed: !!c,
      category: c?.category ?? null,
      retainUntil: c?.retainUntil ?? null,
      legalHold: c?.legalHold ?? false,
      disposed: !!c?.disposedAt,
    };
  });
  return {
    categories: R.CLOSE_CATEGORIES,
    items,
    tally: {
      toClose: items.filter((i) => !i.closed && ["completed", "referred"].includes(i.status))
        .length,
      open: items.filter((i) => !i.closed && !["completed", "referred"].includes(i.status)).length,
      closed: items.filter((i) => i.closed && !i.disposed).length,
      disposed: items.filter((i) => i.disposed).length,
    },
  };
}
export async function counsellingClose(
  actor: Actor,
  requestId: string,
  c: { category: string; followUpOffered: boolean },
) {
  if (!isIn(CNL_ROLES, actor.role)) fail(403, "Only the counsellor closes a counselling case.");
  const r = await prisma.counsellingRequest.findUnique({ where: { id: requestId } });
  if (!r) fail(404, "That case does not exist.");
  if (await prisma.b6CounsellingClosure.findUnique({ where: { requestId } }))
    fail(409, "That case is already closed.");
  const bad = R.closureProblem({
    category: c.category,
    status: r.status,
    hasAppointmentInFuture:
      !!r.scheduledAt && r.scheduledAt.getTime() > Date.now() && r.status === "scheduled",
  });
  if (bad) fail(409, bad);
  const pol = (await policyMap()).get("counselling_case")!;
  const now = new Date();
  await prisma.$transaction([
    prisma.counsellingRequest.update({
      where: { id: requestId },
      data: {
        status: R.closedStatusFor(c.category, r.status),
        closedAt: now,
        handledById: actor.id,
      },
    }),
    prisma.b6CounsellingClosure.create({
      data: {
        requestId,
        closedById: actor.id,
        closedAt: now,
        category: c.category,
        followUpOffered: c.followUpOffered,
        retainUntil: R.dueOn(now, pol.periodMonths),
      },
    }),
  ]);
  await audit(actor, "COUNSELLING_CASE_CLOSED", "CounsellingRequest", requestId, {
    category: c.category,
  });
  const st = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (st)
    await notify(
      [st.userId],
      "Your support case is closed",
      c.followUpOffered
        ? "You can ask for support again at any time from the Wellbeing page."
        : "You can ask for support again at any time.",
    );
  return { ok: true, retainUntil: R.dueOn(now, pol.periodMonths) };
}
export async function counsellingHold(actor: Actor, requestId: string, hold: boolean) {
  if (!isIn(["COUNSELLOR", "PRINCIPAL"], actor.role))
    fail(403, "Only the counsellor or Principal can set a legal hold.");
  const c = await prisma.b6CounsellingClosure.findUnique({ where: { requestId } });
  if (!c) fail(404, "Close the case before setting a hold.");
  if (c.disposedAt) fail(409, "The content is already disposed.");
  await prisma.b6CounsellingClosure.update({ where: { requestId }, data: { legalHold: hold } });
  await audit(
    actor,
    hold ? "COUNSELLING_HOLD_SET" : "COUNSELLING_HOLD_RELEASED",
    "CounsellingRequest",
    requestId,
    {},
  );
  return { ok: true };
}
export async function counsellingDue(actor: Actor) {
  mayView(actor, "counselling_case");
  const now = new Date();
  const pol = (await policyMap()).get("counselling_case")!;
  const rows = await prisma.b6CounsellingClosure.findMany({
    where: { retainUntil: { lte: now }, disposedAt: null },
    orderBy: { retainUntil: "asc" },
    take: 400,
  });
  const [hold, open] = await Promise.all([
    holdState("counselling_case"),
    prisma.b6DisposalProposal.findMany({
      where: { area: "counselling_case", status: { in: ["proposed", "approved"] } },
      select: { items: true },
    }),
  ]);
  const reqs = await prisma.counsellingRequest.findMany({
    where: { id: { in: rows.map((r) => r.requestId) } },
    select: { id: true, studentId: true, status: true },
  });
  const rm = new Map(reqs.map((r) => [r.id, r]));
  const later = await prisma.counsellingRequest.findMany({
    where: {
      status: { in: ["requested", "scheduled"] },
      studentId: { in: reqs.map((r) => r.studentId) },
    },
    select: { studentId: true },
  });
  const reopened = new Set(later.map((l) => l.studentId));
  const queued = new Set(open.flatMap((o) => (o.items as { id: string }[]).map((i) => i.id)));
  const items = rows.map((c) => {
    const r = rm.get(c.requestId);
    return {
      id: c.requestId,
      ref: R.caseLabel(c.requestId, c.closedAt),
      closedAt: c.closedAt,
      retainedUntil: c.retainUntil,
      blocks: R.counsellingBlocks({
        legalHold: c.legalHold,
        classHeld: hold.classHeld,
        reopened: !!r && reopened.has(r.studentId),
      }),
      queued: queued.has(c.requestId),
    };
  });
  return {
    policy: pol,
    items,
    tally: {
      eligible: items.filter((i) => !i.blocks.length && !i.queued).length,
      blocked: items.filter((i) => i.blocks.length).length,
      queued: items.filter((i) => i.queued).length,
    },
  };
}
export async function counsellingPropose(actor: Actor, ids: string[], note: string) {
  if (!isIn(CNL_ROLES, actor.role))
    fail(403, "Only the counsellor proposes disposal of counselling content.");
  if (!ids.length) fail(400, "Tick at least one case.");
  if (note.trim().length < 20)
    fail(400, "Say why, in at least 20 characters. Do not put names or details of the case in it.");
  const due = await counsellingDue(actor);
  const pick = due.items.filter((i) => ids.includes(i.id));
  if (pick.length !== ids.length) fail(400, "One of the cases is not past its retention date.");
  const bad = pick.find((i) => i.queued);
  if (bad) fail(409, `${bad.ref} is already in an open proposal.`);
  const ok = pick.filter((i) => !i.blocks.length);
  if (!ok.length) fail(409, "Every ticked case has a reason to keep it.");
  const row = await prisma.b6DisposalProposal.create({
    data: {
      code: await nextCode("counselling_case"),
      area: "counselling_case",
      items: ok.map((i) => ({ id: i.id, label: i.ref, reason: "retention period ended" })) as never,
      heldItems: pick
        .filter((i) => i.blocks.length)
        .map((i) => ({ id: i.id, label: i.ref, why: i.blocks.join("; ") })) as never,
      note: note.trim(),
      proposedById: actor.id,
    },
  });
  await audit(actor, "COUNSELLING_DISPOSAL_PROPOSED", "B6DisposalProposal", row.id, {
    code: row.code,
    cases: ok.length,
  });
  const pr = await prisma.user.findMany({
    where: { role: "PRINCIPAL", isActive: true },
    select: { id: true },
  });
  await notify(
    pr.map((p) => p.id),
    `Disposal proposal ${row.code}`,
    "A disposal proposal is waiting for your decision.",
  );
  return { id: row.id, code: row.code, proposed: ok.length, leftOut: pick.length - ok.length };
}

// ===== shared: proposals, decision, execution
const shapeP = (p: any, who: Map<string, any>) => ({
  id: p.id,
  code: p.code,
  area: p.area,
  status: p.status,
  items: p.items as { id: string; label: string; reason: string }[],
  heldItems: p.heldItems as { id: string; label: string; why: string }[],
  note: p.note,
  proposedBy: nameOf(who, p.proposedById),
  decidedBy: nameOf(who, p.decidedById),
  decidedAt: p.decidedAt,
  decisionNote: p.decisionNote,
  executedAt: p.executedAt,
  certificate: p.certificate,
  createdAt: p.createdAt,
  approvalValidUntil:
    p.decidedAt && p.status === "approved"
      ? new Date(p.decidedAt.getTime() + R.APPROVAL_VALID_DAYS * R.DAY)
      : null,
});
export async function proposals(actor: Actor, area: string) {
  mayView(actor, area);
  const rows = await prisma.b6DisposalProposal.findMany({
    where: { area },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.flatMap((r) => [r.proposedById, r.decidedById]));
  return {
    items: rows.map((r) => shapeP(r, who)),
    canPropose: isIn(opFor(area), actor.role),
    canDecide: actor.role === "PRINCIPAL",
  };
}
export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  const p = await prisma.b6DisposalProposal.findUnique({ where: { id } });
  if (!p) fail(404, "That proposal does not exist.");
  mayView(actor, p.area);
  const bad = R.decisionProblem(p, actor, approve, note);
  if (bad) fail(p.status !== "proposed" ? 409 : 403, bad);
  await prisma.b6DisposalProposal.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note.trim() || null,
    },
  });
  await audit(
    actor,
    approve ? "DISPOSAL_APPROVED" : "DISPOSAL_REJECTED",
    "B6DisposalProposal",
    id,
    { code: p.code },
  );
  await notify(
    [p.proposedById],
    `Disposal proposal ${p.code} ${approve ? "approved" : "rejected"}`,
    approve ? "You can execute it within 30 days." : "See the Principal's note in the proposal.",
  );
  return { ok: true };
}
export async function execute(actor: Actor, id: string) {
  const p = await prisma.b6DisposalProposal.findUnique({ where: { id } });
  if (!p) fail(404, "That proposal does not exist.");
  if (!isIn(opFor(p.area), actor.role)) fail(403, "Your role cannot execute this disposal.");
  const bad = R.executionProblem(p, new Date());
  if (bad) fail(409, bad);
  const items = p.items as { id: string; label: string }[];
  const now = new Date();
  const hold = await holdState(p.area);
  const done: string[] = [];
  const stopped: { id: string; label: string; why: string }[] = [];
  for (const it of items) {
    if (p.area === "attachment_evidence") {
      const [inc, fu, queried] = await Promise.all([
        prisma.attachmentIncident.count({
          where: { placementId: it.id, status: { in: ["reported", "escalated"] } },
        }),
        prisma.attachmentVisit.count({
          where: { placementId: it.id, followUpBy: { not: null }, followUpDone: false },
        }),
        prisma.b6CompletionConfirmation.count({ where: { placementId: it.id, status: "queried" } }),
      ]);
      const why = R.attachmentBlocks({
        openIncidents: inc,
        openFollowUps: fu,
        classHeld: hold.classHeld,
        placementHold: hold.refs.has(it.id),
        completionQueried: queried > 0,
      });
      if (why.length) {
        stopped.push({ id: it.id, label: it.label, why: why.join("; ") });
        continue;
      }
      await prisma.$transaction([
        prisma.logbookEntry.deleteMany({ where: { placementId: it.id } }),
        prisma.attachmentVisit.deleteMany({ where: { placementId: it.id } }),
        prisma.b6SupervisorFeedback.deleteMany({ where: { placementId: it.id } }),
        prisma.attachmentIncident.updateMany({
          where: { placementId: it.id },
          data: {
            description: "[disposed under retention policy]",
            resolution: null,
            escalationNote: null,
          },
        }),
      ]);
    } else {
      const c = await prisma.b6CounsellingClosure.findUnique({ where: { requestId: it.id } });
      const why = R.counsellingBlocks({
        legalHold: !!c?.legalHold,
        classHeld: hold.classHeld,
        reopened: false,
      });
      if (!c || c.disposedAt || why.length) {
        stopped.push({ id: it.id, label: it.label, why: why.join("; ") || "already disposed" });
        continue;
      }
      await prisma.$transaction([
        prisma.counsellingRequest.update({
          where: { id: it.id },
          data: { reason: "[disposed under retention policy]", counsellorNote: null },
        }),
        prisma.b6CounsellingClosure.update({
          where: { requestId: it.id },
          data: { disposedAt: now },
        }),
      ]);
    }
    done.push(it.id);
  }
  const digest = R.digestOf(done, now);
  await prisma.b6DisposalProposal.update({
    where: { id },
    data: {
      status: done.length ? "executed" : "blocked",
      executedAt: now,
      executedById: actor.id,
      certificate: done.length ? digest : null,
      heldItems: [...(p.heldItems as object[]), ...stopped] as never,
    },
  });
  if (done.length)
    await prisma.b6DeletionEvidence
      .create({
        data: {
          code: `DEL-${p.code}`,
          recordClass: R.areaOf(p.area)!.heldClass,
          source: "disposal_proposal",
          sourceRef: p.id,
          itemCount: done.length,
          method:
            p.area === "attachment_evidence"
              ? "Rows deleted (logbook, visits, supervisor feedback); incident text blanked"
              : "Case content blanked; case reference kept for statistics",
          executedAt: now,
          executedById: actor.id,
          digest,
          backupExpiresAt: new Date(now.getTime() + 35 * R.DAY),
        },
      })
      .catch(() => null);
  await audit(actor, "DISPOSAL_EXECUTED", "B6DisposalProposal", id, {
    code: p.code,
    disposed: done.length,
    stopped: stopped.length,
  });
  return { disposed: done.length, stopped, certificate: done.length ? digest : null };
}
