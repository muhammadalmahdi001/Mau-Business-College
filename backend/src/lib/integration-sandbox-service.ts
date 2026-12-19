// A44 DEV010 — integration sandbox: an expiring sandbox with its own API key (shown once, stored hashed) and deterministic seeded test data, so partners can try integrations without touching real learners.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { generateTestData, hashKey, sandboxKeyShape, testDataProblems } from "./a44-dev-rules.js";
import { fail, audit, j, mustBeDev, bounded, type Actor } from "./a44-kit.js";

export async function create(
  actor: Actor,
  input: { name: string; days?: number; students?: number; courses?: number },
) {
  mustBeDev(actor);
  if (input.name.trim().length < 3) fail(400, "Name the sandbox.");
  const p = testDataProblems(input);
  if (p.length) fail(400, p[0]);
  const active = await prisma.a44Sandbox.count({
    where: { ownerId: actor.id, revokedAt: null, expiresAt: { gt: new Date() } },
  });
  if (active >= 5) fail(409, "You already have 5 active sandboxes.");
  const key = "sbx_" + randomBytes(20).toString("hex");
  const days = bounded(input.days, 14, 1, 90);
  const seed = randomBytes(6).toString("hex");
  const row = await prisma.a44Sandbox.create({
    data: {
      name: input.name.trim(),
      ownerId: actor.id,
      keyHash: hashKey(key),
      seed: j({ seed, students: input.students ?? 20, courses: input.courses ?? 3 }),
      expiresAt: new Date(Date.now() + days * 86_400_000),
    },
  });
  await audit(actor.id, "dev.sandbox.create", "A44Sandbox", row.id, { days });
  return {
    id: row.id,
    name: row.name,
    apiKey: key,
    expiresAt: row.expiresAt,
    note: "Copy the key now; it cannot be shown again.",
  };
}
export async function authenticate(key: string) {
  if (!sandboxKeyShape(key)) return null;
  const row = await prisma.a44Sandbox.findFirst({
    where: { keyHash: hashKey(key), revokedAt: null, expiresAt: { gt: new Date() } },
  });
  return row;
}
export async function data(key: string) {
  const sb = await authenticate(key);
  if (!sb) return fail(401, "Sandbox key is invalid, revoked or expired.");
  const s = sb.seed as { seed: string; students: number; courses: number };
  return { sandbox: sb.name, expiresAt: sb.expiresAt, ...generateTestData(s.seed, s) };
}
export async function list(actor: Actor) {
  mustBeDev(actor);
  const rows = await prisma.a44Sandbox.findMany({
    where: { ownerId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    expiresAt: r.expiresAt,
    revoked: !!r.revokedAt,
    active: !r.revokedAt && r.expiresAt > new Date(),
  }));
}
export async function revoke(actor: Actor, id: string) {
  mustBeDev(actor);
  const r = await prisma.a44Sandbox.findUnique({ where: { id } });
  if (!r || r.ownerId !== actor.id) return fail(404, "Sandbox not found.");
  await prisma.a44Sandbox.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(actor.id, "dev.sandbox.revoke", "A44Sandbox", id, {});
  return { revoked: true };
}
export async function reset(actor: Actor, id: string) {
  mustBeDev(actor);
  const r = await prisma.a44Sandbox.findUnique({ where: { id } });
  if (!r || r.ownerId !== actor.id || r.revokedAt) return fail(404, "Sandbox not found.");
  const s = r.seed as { students: number; courses: number };
  await prisma.a44Sandbox.update({
    where: { id },
    data: { seed: j({ ...s, seed: randomBytes(6).toString("hex") }) },
  });
  return { reset: true };
}
