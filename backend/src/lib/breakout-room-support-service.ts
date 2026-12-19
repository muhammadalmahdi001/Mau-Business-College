// A43 LIVE013 — breakout-room support: split the class into rooms (even or random, capacity-checked), move people, open and close the rooms, and give each learner their own room link. Moving people between provider rooms needs a live provider.
import { prisma } from "./prisma.js";
import { assignBreakouts, moveToRoom, providerJoin } from "./a43-live-rules.js";
import {
  mustHost,
  mustJoin,
  enrolledUserIds,
  logEvent,
  displayNameOf,
  notify,
} from "./a43-live-support.js";
import { providerFor } from "./video-conferencing-integration-service.js";
import { fail, type Actor } from "./a43-kit.js";
export async function create(
  actor: Actor,
  sessionId: string,
  input: {
    rooms: number;
    strategy: "even" | "random";
    capacity?: number;
    names?: string[];
    seed?: number;
  },
) {
  const s = await mustHost(actor, sessionId);
  if (await prisma.a43LiveBreakout.count({ where: { sessionId, status: "open" } }))
    fail(409, "Close the open rooms first.");
  const present = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: "join" },
    select: { userId: true },
    take: 3000,
  });
  const staffIds = new Set<string>([s.hostUserId]);
  const learners = [...new Set(present.map((p) => p.userId))].filter((u) => !staffIds.has(u));
  const pool = learners.length ? learners : await enrolledUserIds(s.courseId);
  let groups: string[][];
  try {
    groups = assignBreakouts(
      pool,
      input.rooms,
      input.strategy,
      input.capacity ?? 8,
      input.seed ?? Date.now() % 100000,
    );
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const rows = [];
  for (let i = 0; i < groups.length; i++)
    rows.push(
      await prisma.a43LiveBreakout.create({
        data: {
          sessionId,
          name: input.names?.[i] ?? `Room ${i + 1}`,
          capacity: input.capacity ?? 8,
          memberIds: groups[i],
          status: "open",
          openedAt: new Date(),
        },
      }),
    );
  for (const r of rows)
    for (const u of r.memberIds as string[])
      await notify(u, `Breakout: ${r.name}`, `You are in ${r.name} for "${s.title}".`);
  return rows.map((r) => ({ id: r.id, name: r.name, members: (r.memberIds as string[]).length }));
}
export async function list(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveBreakout.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
  });
  const host = actor.role !== "STUDENT" || s.hostUserId === actor.id;
  return rows
    .filter((r) => host || (r.memberIds as string[]).includes(actor.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      capacity: r.capacity,
      members: host ? r.memberIds : undefined,
      count: (r.memberIds as string[]).length,
      mine: (r.memberIds as string[]).includes(actor.id),
    }));
}
export async function move(actor: Actor, sessionId: string, userId: string, toRoomId: string) {
  await mustHost(actor, sessionId);
  const rows = await prisma.a43LiveBreakout.findMany({
    where: { sessionId, status: "open" },
    orderBy: { createdAt: "asc" },
  });
  const to = rows.findIndex((r) => r.id === toRoomId);
  if (to < 0) return fail(404, "Room not found or closed.");
  let next: string[][];
  try {
    next = moveToRoom(
      rows.map((r) => r.memberIds as string[]),
      userId,
      to,
      rows[to].capacity,
    );
  } catch (e) {
    return fail(409, (e as Error).message);
  }
  for (let i = 0; i < rows.length; i++)
    await prisma.a43LiveBreakout.update({
      where: { id: rows[i].id },
      data: { memberIds: next[i] },
    });
  return { userId, room: rows[to].name };
}
export async function closeAll(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const r = await prisma.a43LiveBreakout.updateMany({
    where: { sessionId, status: "open" },
    data: { status: "closed", closedAt: new Date() },
  });
  await logEvent(sessionId, actor.id, "breakout_closed", { rooms: r.count });
  return { closed: r.count };
}
export async function myRoomLink(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const r = (await prisma.a43LiveBreakout.findMany({ where: { sessionId, status: "open" } })).find(
    (x) => (x.memberIds as string[]).includes(actor.id),
  );
  if (!r) return fail(404, "You are not in a breakout room.");
  const p = await providerFor(s.courseId);
  if (!p) return fail(409, "No video provider is set.");
  const j = providerJoin({
    provider: p.provider,
    baseUrl: p.baseUrl,
    room: `${s.id}-${r.id}`,
    displayName: await displayNameOf(actor.id),
    userId: actor.id,
    moderator: false,
    secret: p.secretRef ? process.env[p.secretRef] : undefined,
  });
  return { room: r.name, url: j.url };
}
