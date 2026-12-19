// B2 BRD-002 (board packs) and BRD-020 (board-document access history).
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { assertCapability } from "./capability-matrix-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import { canOpenPack, itemProblem, packProblem, publishProblem } from "./gov-board-rules.js";

export async function createPack(actor: Actor, i: { title: string; meetingId?: string | null }) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const bad = packProblem(i);
  if (bad) fail(400, bad);
  if (
    i.meetingId &&
    !(await prisma.meeting.findUnique({ where: { id: i.meetingId }, select: { id: true } }))
  )
    fail(404, "Meeting not found.");
  const version = i.meetingId
    ? (await prisma.govBoardPack.count({ where: { meetingId: i.meetingId } })) + 1
    : 1;
  const p = await prisma.govBoardPack.create({
    data: { title: i.title.trim(), meetingId: i.meetingId ?? null, version, createdById: actor.id },
  });
  await audit(actor, "PACK_CREATE", "GovBoardPack", p.id, { version });
  return p;
}

export async function addItem(
  actor: Actor,
  packId: string,
  i: { kind: string; title: string; fileUrl: string; confidential?: boolean },
) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const p = await prisma.govBoardPack.findUnique({ where: { id: packId } });
  if (!p) fail(404, "Pack not found.");
  const bad = itemProblem({ ...i, packStatus: p.status });
  if (bad) fail(409, bad);
  const position = (await prisma.govBoardPackItem.count({ where: { packId } })) + 1;
  return prisma.govBoardPackItem.create({
    data: {
      packId,
      position,
      kind: i.kind,
      title: i.title.trim(),
      fileUrl: i.fileUrl.trim(),
      confidential: !!i.confidential,
      addedById: actor.id,
    },
  });
}

export async function removeItem(actor: Actor, itemId: string) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const it = await prisma.govBoardPackItem.findUnique({
    where: { id: itemId },
    include: { pack: true },
  });
  if (!it) fail(404, "Document not found.");
  if (it.pack.status !== "draft") fail(409, "Only a draft pack can be changed.");
  await prisma.govBoardPackItem.delete({ where: { id: itemId } });
  return { ok: true };
}

export async function packs(actor: Actor) {
  await assertBusinessRecordAccess(actor, "board_papers");
  const rows = await prisma.govBoardPack.findMany({
    orderBy: { createdAt: "desc" },
    include: { items: { select: { kind: true } } },
    take: 100,
  });
  const meetings = await prisma.meeting.findMany({
    where: { id: { in: rows.map((r) => r.meetingId).filter((x): x is string => !!x) } },
    select: { id: true, title: true, scheduledAt: true },
  });
  const mt = new Map(meetings.map((m) => [m.id, m]));
  const views = await prisma.govBoardDocAccess.groupBy({ by: ["packId"], _count: { _all: true } });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    version: p.version,
    status: p.status,
    publishedAt: p.publishedAt,
    meeting: p.meetingId ? (mt.get(p.meetingId)?.title ?? null) : null,
    meetingAt: p.meetingId ? (mt.get(p.meetingId)?.scheduledAt ?? null) : null,
    items: p.items.length,
    hasAgenda: p.items.some((x) => x.kind === "agenda"),
    opens: views.find((v) => v.packId === p.id)?._count._all ?? 0,
  }));
}

export async function publish(actor: Actor, packId: string) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  await assertCapability(actor, "board.pack.publish");
  const p = await prisma.govBoardPack.findUnique({
    where: { id: packId },
    include: { items: true },
  });
  if (!p) fail(404, "Pack not found.");
  const m = p.meetingId ? await prisma.meeting.findUnique({ where: { id: p.meetingId } }) : null;
  const unresolved = p.meetingId
    ? await prisma.govCoiDeclaration.count({
        where: { meetingId: p.meetingId, hasInterest: true, status: "declared" },
      })
    : 0;
  const bad = publishProblem({
    status: p.status,
    kinds: p.items.map((x) => x.kind),
    meetingInPast: !!m && m.scheduledAt.getTime() < Date.now(),
    unresolvedCoi: unresolved,
  });
  if (bad) fail(409, bad);
  await prisma.govBoardPack.update({
    where: { id: packId },
    data: { status: "published", publishedAt: new Date(), publishedById: actor.id },
  });
  const members = await prisma.user.findMany({
    where: { role: "BOARD_MEMBER", isActive: true },
    select: { id: true },
    take: 50,
  });
  await notify(
    members.map((x) => x.id),
    `Board pack published: ${p.title}`,
    "Open the board library to read it.",
  );
  await audit(actor, "PACK_PUBLISH", "GovBoardPack", packId, { items: p.items.length });
  return { ok: true };
}

export async function withdraw(actor: Actor, packId: string, reason: string) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const p = await prisma.govBoardPack.findUnique({ where: { id: packId } });
  if (!p || p.status !== "published") fail(409, "Only a published pack can be withdrawn.");
  if (reason.trim().length < 10) fail(400, "Give a reason (at least 10 characters).");
  await prisma.govBoardPack.update({ where: { id: packId }, data: { status: "withdrawn" } });
  await audit(actor, "PACK_WITHDRAW", "GovBoardPack", packId, { reason });
  return { ok: true };
}

/** What a board member sees: published packs only. Opening a pack is logged. */
export async function library(actor: Actor) {
  const rows = await prisma.govBoardPack.findMany({
    where: { status: "published" },
    orderBy: { publishedAt: "desc" },
    take: 50,
  });
  const meetings = await prisma.meeting.findMany({
    where: { id: { in: rows.map((r) => r.meetingId).filter((x): x is string => !!x) } },
    select: { id: true, title: true, scheduledAt: true },
  });
  const mt = new Map(meetings.map((m) => [m.id, m]));
  return rows
    .map((p) => ({
      id: p.id,
      title: p.title,
      version: p.version,
      publishedAt: p.publishedAt,
      meeting: p.meetingId ? (mt.get(p.meetingId)?.title ?? null) : null,
      meetingAt: p.meetingId ? (mt.get(p.meetingId)?.scheduledAt ?? null) : null,
    }))
    .filter(() =>
      ["BOARD_MEMBER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(actor.role),
    );
}

export async function open(actor: Actor, packId: string) {
  const p = await prisma.govBoardPack.findUnique({
    where: { id: packId },
    include: { items: { orderBy: { position: "asc" } } },
  });
  if (!p) fail(404, "Pack not found.");
  if (!canOpenPack(p.status, actor.role, actor.role === "BOARD_MEMBER")) {
    // Drafts are visible to the people who may edit board papers.
    await assertBusinessRecordAccess(actor, "board_papers");
  }
  await prisma.govBoardDocAccess.create({
    data: { packId, userId: actor.id, userRole: actor.role, action: "view" },
  });
  const recusals = p.meetingId
    ? await prisma.govCoiDeclaration.findMany({
        where: { meetingId: p.meetingId, hasInterest: true, userId: actor.id },
        select: { entityName: true, managementPlan: true },
      })
    : [];
  return {
    id: p.id,
    title: p.title,
    status: p.status,
    version: p.version,
    yourConflicts: recusals,
    items: p.items.map((x) => ({
      id: x.id,
      position: x.position,
      kind: x.kind,
      title: x.title,
      confidential: x.confidential,
    })),
  };
}

/** Downloading a document is a separate, logged step so the access history shows who actually took a copy. */
export async function download(actor: Actor, itemId: string) {
  const it = await prisma.govBoardPackItem.findUnique({
    where: { id: itemId },
    include: { pack: true },
  });
  if (!it) fail(404, "Document not found.");
  if (!canOpenPack(it.pack.status, actor.role, actor.role === "BOARD_MEMBER"))
    await assertBusinessRecordAccess(actor, "board_papers");
  await prisma.govBoardDocAccess.create({
    data: { packId: it.packId, itemId, userId: actor.id, userRole: actor.role, action: "download" },
  });
  return { fileUrl: it.fileUrl, title: it.title };
}

export async function accessHistory(actor: Actor, packId: string) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const rows = await prisma.govBoardDocAccess.findMany({
    where: { packId },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const items = await prisma.govBoardPackItem.findMany({
    where: { packId },
    select: { id: true, title: true },
  });
  const it = new Map(items.map((x) => [x.id, x.title]));
  const who = await people(rows.map((r) => r.userId));
  const board = await prisma.user.findMany({
    where: { role: "BOARD_MEMBER", isActive: true },
    select: { id: true },
  });
  const seen = new Set(rows.map((r) => r.userId));
  return {
    notOpened: board.filter((b) => !seen.has(b.id)).map((b) => nameOf(who, b.id) || b.id),
    rows: rows.map((r) => ({
      id: r.id,
      who: nameOf(who, r.userId),
      role: r.userRole,
      action: r.action,
      document: r.itemId ? (it.get(r.itemId) ?? "") : "Whole pack",
      at: r.createdAt,
    })),
  };
}
