// B7 ATT-011/012 follow-up tracker: pulls open visit follow-ups and incidents into one work queue with a deadline clock and an escalation ladder.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-vfu-rules.js";

export const WORK = ["ATTACHMENT_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const READ = [...WORK, "AUDITOR", "QA_OFFICER", "CAREER_OFFICER"] as const;

/** Create tracker rows for every open visit follow-up and unresolved incident that has none. Safe to run repeatedly. */
export async function importOpen(actor: Actor) {
  may(WORK, actor, "Only attachment staff import follow-ups.");
  const owner = actor.id;
  const visits = await prisma.attachmentVisit.findMany({
    where: { followUpDone: false, followUpBy: { not: null } },
  });
  const incidents = await prisma.attachmentIncident.findMany({
    where: { status: { in: ["reported", "escalated"] } },
  });
  let created = 0;
  const make = async (
    x: { sourceType: string; sourceId: string; action: string; dueAt: Date },
    placementId: string,
    ownerId: string,
  ) => {
    const hit = await prisma.b7AttFollowUp.findUnique({
      where: {
        sourceType_sourceId_action: {
          sourceType: x.sourceType,
          sourceId: x.sourceId,
          action: x.action,
        },
      },
    });
    if (hit) return;
    await prisma.b7AttFollowUp.create({
      data: { ...x, placementId, ownerId, createdById: actor.id },
    });
    created++;
  };
  for (const v of visits) {
    const x = R.fromVisit(v);
    if (x) await make(x, v.placementId, v.visitorId || owner);
  }
  for (const i of incidents) {
    const x = R.fromIncident(i);
    if (x) await make(x, i.placementId, owner);
  }
  await audit(actor, "VFU_IMPORT", "B7AttFollowUp", "bulk", { created });
  return { created };
}
export async function board(actor: Actor, mine: boolean, status?: string) {
  may(READ, actor, "Follow-ups are for attachment staff.");
  const now = new Date();
  const rows = await prisma.b7AttFollowUp.findMany({
    where: {
      ...(mine ? { ownerId: actor.id } : {}),
      ...(status ? { status } : { status: "open" }),
    },
    orderBy: { dueAt: "asc" },
    take: 400,
  });
  const ps = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) } },
    include: { employer: { select: { name: true } }, student: { select: { fullName: true } } },
  });
  const who = await people(rows.map((r) => r.ownerId));
  const items = rows.map((r) => {
    const p = ps.find((x) => x.id === r.placementId);
    const st = R.state(r, now);
    return {
      id: r.id,
      source: R.SOURCE_LABEL[r.sourceType] ?? r.sourceType,
      sourceType: r.sourceType,
      action: r.action,
      student: p?.student.fullName ?? "",
      employer: p?.employer.name ?? "",
      owner: nameOf(who, r.ownerId),
      mine: r.ownerId === actor.id,
      dueAt: r.dueAt,
      state: st,
      level: r.level,
      levelLabel: R.LEVELS[r.level].label,
      shouldBeLevel:
        st === "overdue"
          ? R.levelFor(r.dueAt, now, r.sourceType === "incident" ? "critical" : undefined)
          : 0,
      doneAt: r.doneAt,
      doneNote: r.doneNote,
    };
  });
  return {
    items,
    digest: R.digest(items),
    canWaive: ["ATTACHMENT_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"].includes(
      actor.role,
    ),
  };
}
export async function add(
  actor: Actor,
  i: { placementId: string; action: string; dueAt: Date; ownerId?: string },
) {
  may(WORK, actor, "Only attachment staff add follow-ups.");
  const bad = R.addProblem({ ...i, now: new Date() });
  if (bad) fail(400, bad);
  if (
    !(await prisma.attachmentPlacement.findUnique({
      where: { id: i.placementId },
      select: { id: true },
    }))
  )
    fail(404, "Placement not found.");
  const ownerId = i.ownerId ?? actor.id;
  const row = await prisma.b7AttFollowUp
    .create({
      data: {
        sourceType: "assessment",
        sourceId: i.placementId,
        placementId: i.placementId,
        action: i.action.trim(),
        ownerId,
        dueAt: i.dueAt,
        createdById: actor.id,
      },
    })
    .catch(() => fail(409, "That exact action is already on the list."));
  await notify(
    [ownerId],
    "Attachment follow-up assigned",
    `A follow-up is due ${i.dueAt.toISOString().slice(0, 10)}.`,
  );
  return { id: row.id };
}
export async function finish(actor: Actor, id: string, kind: "done" | "waived", note: string) {
  may(READ, actor, "Follow-ups are for attachment staff.");
  const f = await prisma.b7AttFollowUp.findUnique({ where: { id } });
  if (!f) fail(404, "Follow-up not found.");
  if (f.status !== "open") fail(409, "This follow-up is already closed.");
  if (
    kind === "done" &&
    f.ownerId !== actor.id &&
    !(WORK as readonly string[]).includes(actor.role)
  )
    fail(403, "Only the owner or a senior officer can mark this done.");
  const bad = R.doneProblem(note, kind, actor.role);
  if (bad) fail(400, bad);
  await prisma.b7AttFollowUp.update({
    where: { id },
    data: { status: kind, doneAt: new Date(), doneNote: note.trim() },
  });
  if (f.sourceType === "visit")
    await prisma.attachmentVisit
      .update({
        where: { id: f.sourceId },
        data: { followUpDone: true, followUpNote: note.trim() },
      })
      .catch(() => null);
  await audit(actor, "VFU_" + kind.toUpperCase(), "B7AttFollowUp", id);
  return { status: kind };
}
export async function reassign(actor: Actor, id: string, ownerId: string) {
  may(WORK, actor, "Only attachment staff reassign.");
  const f = await prisma.b7AttFollowUp.findUnique({ where: { id } });
  if (!f || f.status !== "open") fail(404, "Open follow-up not found.");
  if (
    !(await prisma.user.findFirst({ where: { id: ownerId, isActive: true }, select: { id: true } }))
  )
    fail(404, "Choose a person from the list.");
  await prisma.b7AttFollowUp.update({ where: { id }, data: { ownerId } });
  await notify([ownerId], "Attachment follow-up assigned", "A follow-up was assigned to you.");
  return { ok: true };
}
/** Raise the escalation level of every overdue item to the step its lateness calls for, notifying the senior person at that step. */
export async function escalate(actor: Actor) {
  may(WORK, actor, "Only attachment staff run escalation.");
  const now = new Date();
  const open = await prisma.b7AttFollowUp.findMany({
    where: { status: "open", dueAt: { lt: now } },
  });
  let raised = 0;
  for (const f of open) {
    const want = R.levelFor(f.dueAt, now, f.sourceType === "incident" ? "critical" : undefined);
    if (want <= f.level) continue;
    const role = R.LEVELS[want].role;
    const to = await prisma.user.findMany({
      where: { role: role as never, isActive: true },
      select: { id: true },
    });
    await prisma.b7AttFollowUp.update({
      where: { id: f.id },
      data: { level: want, escalatedAt: now },
    });
    await notify(
      to.map((t) => t.id),
      "Attachment follow-up overdue",
      `A ${f.sourceType} follow-up is ${Math.floor((now.getTime() - f.dueAt.getTime()) / 86_400_000)} day(s) late and was escalated to you.`,
    );
    raised++;
  }
  await audit(actor, "VFU_ESCALATE", "B7AttFollowUp", "bulk", { raised });
  return { raised, checked: open.length };
}
export async function staff(actor: Actor) {
  may(READ, actor, "Follow-ups are for attachment staff.");
  const u = await prisma.user.findMany({
    where: {
      isActive: true,
      role: {
        in: [
          "ATTACHMENT_OFFICER",
          "DEPUTY_PRINCIPAL",
          "PRINCIPAL",
          "TRAINER",
          "CAREER_OFFICER",
        ] as never[],
      },
    },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
