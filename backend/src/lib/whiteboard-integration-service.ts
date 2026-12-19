// A43 LIVE015 — whiteboard: an ordered log of drawing operations (stroke, shape, text, erase, undo, clear) that every client replays; only hosts and people they allow may draw. Drawing on a canvas needs a real browser.
import { prisma } from "./prisma.js";
import { boardOpProblems, reduceBoard, type BoardOp } from "./a43-live-rules.js";
import { mustJoin, mustHost, isHostLike, logEvent, enrolledUserIds } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
async function drawers(sessionId: string) {
  const ev = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["board_allow", "board_deny"] } },
    orderBy: { at: "asc" },
    take: 2000,
  });
  const on = new Set<string>();
  for (const e of ev) {
    if (e.kind === "board_allow") on.add(e.userId);
    else on.delete(e.userId);
  }
  return on;
}
export async function allow(actor: Actor, sessionId: string, userId: string, on: boolean) {
  const s = await mustHost(actor, sessionId);
  if (!(await enrolledUserIds(s.courseId)).includes(userId))
    fail(400, "That person is not in this class.");
  await logEvent(sessionId, userId, on ? "board_allow" : "board_deny", { by: actor.id });
  return { userId, canDraw: on };
}
export async function draw(
  actor: Actor,
  sessionId: string,
  op: { op: BoardOp["op"]; payload: Record<string, unknown> },
) {
  const s = await mustJoin(actor, sessionId);
  if (!isHostLike(actor, s) && !(await drawers(sessionId)).has(actor.id))
    fail(403, "The host has not given you the pen.");
  if (op.op === "clear" && !isHostLike(actor, s)) fail(403, "Only the host can clear the board.");
  const pr = boardOpProblems(op);
  if (pr.length) fail(400, pr.join(" "));
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await prisma.a43LiveBoardOp.findFirst({
      where: { sessionId },
      orderBy: { seq: "desc" },
      select: { seq: true },
    });
    try {
      const r = await prisma.a43LiveBoardOp.create({
        data: {
          sessionId,
          userId: actor.id,
          seq: (last?.seq ?? 0) + 1,
          op: op.op,
          payload: op.payload as never,
        },
      });
      return { seq: r.seq };
    } catch {
      /* another client took that sequence number: retry */
    }
  }
  return fail(409, "The board is busy; try again.");
}
export async function sync(actor: Actor, sessionId: string, afterSeq = 0) {
  await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveBoardOp.findMany({
    where: { sessionId, seq: { gt: afterSeq } },
    orderBy: { seq: "asc" },
    take: 500,
  });
  return {
    ops: rows.map((r) => ({ seq: r.seq, userId: r.userId, op: r.op, payload: r.payload })),
    lastSeq: rows.at(-1)?.seq ?? afterSeq,
  };
}
export async function snapshot(actor: Actor, sessionId: string) {
  await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveBoardOp.findMany({
    where: { sessionId },
    orderBy: { seq: "asc" },
    take: 20000,
  });
  return {
    items: reduceBoard(
      rows.map((r) => ({
        op: r.op as BoardOp["op"],
        payload: r.payload as Record<string, unknown>,
        userId: r.userId,
        seq: r.seq,
      })),
    ),
    ops: rows.length,
  };
}
