// B6 ICT-021 secret rotation register and reminders. The value of a secret is never stored or shown.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { ICT_READ, ICT_WORK } from "./b6-tls-service.js";
import { may, clean } from "./b6-util.js";
import * as R from "./b6-sec-rules.js";

const read = (a: Actor) =>
  may(ICT_READ, a, "The secret register is for ICT staff, senior staff and auditors.");
const work = (a: Actor) => may(ICT_WORK, a, "Only ICT staff change the secret register.");

export async function board(actor: Actor) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6SecretRecord.findMany({
    where: { status: "active" },
    orderBy: { name: "asc" },
  });
  const who = await people(rows.map((r) => r.ownerId));
  const items = rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    kindLabel: R.KINDS.find((k) => k.id === r.kind)?.label ?? r.kind,
    location: r.location,
    owner: nameOf(who, r.ownerId),
    rotateEveryDays: r.rotateEveryDays,
    lastRotatedAt: r.lastRotatedAt,
    dueAt: R.dueAt(r.lastRotatedAt, r.rotateEveryDays),
    note: r.rotationNote,
    ...R.state(r.lastRotatedAt, r.rotateEveryDays, now),
  }));
  items.sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    items,
    kinds: R.KINDS,
    limits: { min: R.MIN_DAYS, max: R.MAX_DAYS },
    canWork: ICT_WORK.includes(actor.role as never),
    tally: {
      total: items.length,
      overdue: items.filter((i) => i.state === "overdue").length,
      dueSoon: items.filter((i) => i.state === "due_soon").length,
    },
  };
}
export async function add(
  actor: Actor,
  i: {
    name: string;
    kind: string;
    location: string;
    rotateEveryDays?: number;
    lastRotatedAt: Date;
  },
) {
  work(actor);
  const d = {
    name: clean(i.name),
    kind: i.kind,
    location: clean(i.location),
    rotateEveryDays: i.rotateEveryDays ?? R.defaultDays(i.kind),
    lastRotatedAt: i.lastRotatedAt,
  };
  const bad = R.problem(d, new Date());
  if (bad) fail(400, bad);
  if (await prisma.b6SecretRecord.findUnique({ where: { name: d.name } }))
    fail(409, "A secret with that name is already listed.");
  const row = await prisma.b6SecretRecord.create({ data: { ...d, ownerId: actor.id } });
  await audit(actor, "SECRET_LISTED", "B6SecretRecord", row.id, { name: d.name, kind: d.kind });
  return { id: row.id };
}
export async function rotated(actor: Actor, id: string, at: Date, note: string) {
  work(actor);
  const s = await prisma.b6SecretRecord.findUnique({ where: { id } });
  if (!s || s.status !== "active") fail(404, "That secret is not in the register.");
  const bad = R.rotationProblem(s.lastRotatedAt, at, new Date(), note);
  if (bad) fail(400, bad);
  await prisma.b6SecretRecord.update({
    where: { id },
    data: { lastRotatedAt: at, rotationNote: clean(note) || null },
  });
  await audit(actor, "SECRET_ROTATED", "B6SecretRecord", id, {
    name: s.name,
    at: at.toISOString(),
  });
  return { dueAt: R.dueAt(at, s.rotateEveryDays) };
}
export async function reschedule(actor: Actor, id: string, days: number, reason: string) {
  work(actor);
  const s = await prisma.b6SecretRecord.findUnique({ where: { id } });
  if (!s || s.status !== "active") fail(404, "That secret is not in the register.");
  if (!Number.isInteger(days) || days < R.MIN_DAYS || days > R.MAX_DAYS)
    fail(400, `Rotate every ${R.MIN_DAYS} to ${R.MAX_DAYS} days.`);
  if (days > R.defaultDays(s.kind) && clean(reason).length < 20)
    fail(400, "A longer interval than the standard needs a reason (20 characters or more).");
  await prisma.b6SecretRecord.update({ where: { id }, data: { rotateEveryDays: days } });
  await audit(actor, "SECRET_INTERVAL_CHANGED", "B6SecretRecord", id, {
    name: s.name,
    from: s.rotateEveryDays,
    to: days,
    reason: clean(reason),
  });
  return { ok: true };
}
export async function retire(actor: Actor, id: string, reason: string) {
  work(actor);
  const s = await prisma.b6SecretRecord.findUnique({ where: { id } });
  if (!s || s.status !== "active") fail(404, "That secret is not in the register.");
  if (clean(reason).length < 10)
    fail(
      400,
      "Say why it is retired, for example that the service was switched off (10 characters or more).",
    );
  await prisma.b6SecretRecord.update({ where: { id }, data: { status: "retired" } });
  await audit(actor, "SECRET_RETIRED", "B6SecretRecord", id, {
    name: s.name,
    reason: clean(reason),
  });
  return { ok: true };
}
/** Run daily or on demand. One message per owner. */
export async function remind(actor: Actor) {
  work(actor);
  const now = new Date();
  const rows = await prisma.b6SecretRecord.findMany({ where: { status: "active" } });
  const due = rows.filter((r) => R.state(r.lastRotatedAt, r.rotateEveryDays, now).state !== "ok");
  const by = new Map<string, string[]>();
  for (const r of due)
    by.set(r.ownerId, [
      ...(by.get(r.ownerId) ?? []),
      `${r.name} (${R.state(r.lastRotatedAt, r.rotateEveryDays, now).state === "overdue" ? "overdue" : "due soon"})`,
    ]);
  for (const [o, l] of by) await notify([o], "Secrets to rotate", l.join("; "));
  await audit(actor, "SECRET_REMINDERS", "B6SecretRecord", actor.id, {
    owners: by.size,
    secrets: due.length,
  });
  return { reminded: by.size, secrets: due.length };
}
