// B2 governance — one dashboard feed for the Principal and the board secretary.
import { prisma } from "./prisma.js";
import {
  coiCompliance,
  exceptionAgeing,
  memberAttendance,
  packReadRate,
  rollUp,
} from "./gov-analytics-rules.js";
import { people, nameOf } from "./gov-common.js";

export async function dashboard(now = new Date()) {
  const year = now.getUTCFullYear();
  const [objs, att, decls, packs, access, exceptions, board] = await Promise.all([
    prisma.govObjective.findMany({
      select: {
        perspective: true,
        status: true,
        progress: true,
        startDate: true,
        targetDate: true,
      },
      take: 1000,
    }),
    prisma.govAttendance.findMany({
      where: { createdAt: { gte: new Date(Date.UTC(year - 1, now.getUTCMonth(), 1)) } },
      select: { userId: true, status: true },
      take: 20000,
    }),
    prisma.govCoiDeclaration.findMany({
      select: { userId: true, scope: true, status: true, declaredAt: true },
      take: 5000,
    }),
    prisma.govBoardPack.findMany({
      where: { status: "published" },
      orderBy: { publishedAt: "desc" },
      take: 1,
      select: { id: true, title: true, version: true },
    }),
    prisma.govBoardDocAccess.findMany({
      select: { packId: true, userId: true, action: true },
      take: 20000,
    }),
    prisma.govSecurityException.findMany({
      select: { status: true, riskLevel: true, createdAt: true, expiresAt: true },
      take: 2000,
    }),
    prisma.user.findMany({
      where: { role: "BOARD_MEMBER", isActive: true },
      select: { id: true },
      take: 100,
    }),
  ]);
  const boardIds = board.map((b) => b.id);
  const latest = packs[0] ?? null;
  const who = await people([...att.map((a) => a.userId), ...boardIds]);
  const coi = coiCompliance(boardIds, decls, year);
  return {
    objectives: rollUp(objs, now),
    attendance: memberAttendance(att)
      .slice(0, 20)
      .map((a) => ({ ...a, who: nameOf(who, a.userId, a.userId) })),
    coi: { ...coi, missing: coi.missing.map((m) => nameOf(who, m, m)) },
    latestPack: latest
      ? {
          ...latest,
          ...packReadRate(
            boardIds,
            access.filter((a) => a.packId === latest.id),
          ),
        }
      : null,
    exceptions: exceptionAgeing(exceptions, now),
  };
}
