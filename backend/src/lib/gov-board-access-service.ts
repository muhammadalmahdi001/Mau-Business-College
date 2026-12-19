// B3 BRD-020 — a clearer view of the board pack access log: coverage, per-reader counts, untouched documents.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { fail, nameOf, people, type Actor } from "./gov-common.js";
import { coverage, notOpened, perReader, untouchedItems } from "./gov-board-access-rules.js";

export async function packChoices(actor: Actor) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const rows = await prisma.govBoardPack.findMany({
    where: { status: { in: ["published", "withdrawn"] } },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { id: true, title: true, version: true, status: true },
  });
  return rows.map((p) => ({
    id: p.id,
    label: `${p.title} (version ${p.version}${p.status === "withdrawn" ? ", withdrawn" : ""})`,
  }));
}

export async function summary(actor: Actor, packId: string) {
  await assertBusinessRecordAccess(actor, "board_papers", { write: true });
  const pack = await prisma.govBoardPack.findUnique({
    where: { id: packId },
    include: { items: { select: { id: true, title: true } } },
  });
  if (!pack) fail(404, "Pack not found.");
  const rows = await prisma.govBoardDocAccess.findMany({
    where: { packId },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const access = rows.map((r) => ({
    userId: r.userId,
    action: r.action,
    itemId: r.itemId,
    at: r.createdAt,
  }));
  const board = await prisma.user.findMany({
    where: { role: "BOARD_MEMBER", isActive: true },
    select: { id: true },
  });
  const expected = board.map((b) => b.id);
  const missing = notOpened(expected, access);
  const who = await people([...access.map((a) => a.userId), ...missing]);
  const items = new Map(pack.items.map((i) => [i.id, i.title]));
  return {
    pack: { title: pack.title, version: pack.version, status: pack.status },
    expected: expected.length,
    opened: expected.length - missing.length,
    coveragePct: coverage(expected.length, expected.length - missing.length),
    notOpened: missing.map((id) => nameOf(who, id, "Board member")),
    readers: perReader(access).map((r) => ({
      name: nameOf(who, r.userId, "Unknown"),
      views: r.views,
      downloads: r.downloads,
      documents: r.documents,
      lastAt: r.lastAt?.toISOString() ?? null,
    })),
    untouched: untouchedItems(
      pack.items.map((i) => i.id),
      access,
    ).map((id) => items.get(id) ?? "Document"),
  };
}
