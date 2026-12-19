// A45 INTG049 — integration test environments: a developer opens a time-limited environment that answers for SMS, push, email, payment, SSO, helpdesk, storage, video and SIS with fake providers (a message containing FAIL simulates an outage), optionally tied to a seeded API sandbox, so integrations can be tried without a real provider or real data; every check is recorded and the environment expires or is revoked.
import { prisma } from "./prisma.js";
import { testEnvProblems, fakeProvider, TEST_PROVIDERS } from "./a45-intg-rules.js";
import { create as createSandbox } from "./integration-sandbox-service.js";
import { fail, audit, bounded, mustBeDev, type Actor } from "./a45-intg-kit.js";

export async function create(
  actor: Actor,
  i: {
    name: string;
    days?: number;
    mode?: string;
    withSandbox?: boolean;
    overrides?: Record<string, boolean>;
  },
  now = new Date(),
) {
  mustBeDev(actor);
  const days = bounded(i.days, 7, 1, 30),
    mode = i.mode ?? "fake";
  const p = testEnvProblems({ name: i.name, days, mode });
  if (p.length) fail(400, p[0]);
  if (
    (await prisma.a45IntgTestEnv.count({
      where: { ownerId: actor.id, revokedAt: null, expiresAt: { gt: now } },
    })) >= 5
  )
    fail(409, "You already have 5 active test environments.");
  const bad = Object.keys(i.overrides ?? {}).filter(
    (k) => !(TEST_PROVIDERS as readonly string[]).includes(k),
  );
  if (bad.length) fail(400, `Unknown provider: ${bad.join(", ")}.`);
  let sandbox: { id?: string; key?: string } | null = null;
  if (i.withSandbox)
    sandbox = (await createSandbox(actor, { name: `${i.name} sandbox`, days }).catch(
      () => null,
    )) as { id?: string; key?: string } | null;
  const row = await prisma.a45IntgTestEnv.create({
    data: {
      name: i.name.trim(),
      ownerId: actor.id,
      sandboxId: sandbox?.id ?? null,
      mode,
      overrides: (i.overrides ?? {}) as never,
      expiresAt: new Date(now.getTime() + days * 86_400_000),
    },
  });
  await audit(actor.id, "intg.testenv.create", "A45IntgTestEnv", row.id, { mode, days });
  return { ...row, sandboxKey: sandbox?.key ?? null, providers: TEST_PROVIDERS };
}
async function live(actor: Actor, id: string, now: Date) {
  const e = await prisma.a45IntgTestEnv.findUnique({ where: { id } });
  if (!e || e.ownerId !== actor.id) return fail(404, "Test environment not found.");
  if (e.revokedAt || e.expiresAt < now) return fail(410, "This test environment has ended.");
  return e;
}
export async function run(
  actor: Actor,
  id: string,
  provider: string,
  input: string,
  now = new Date(),
) {
  mustBeDev(actor);
  const e = await live(actor, id, now);
  if (!(TEST_PROVIDERS as readonly string[]).includes(provider))
    return fail(400, `Provider must be one of ${TEST_PROVIDERS.join(", ")}.`);
  if (input.length > 2000) return fail(400, "Keep the test input under 2,000 characters.");
  const t = Date.now();
  const forced = (e.overrides as Record<string, boolean>)[provider];
  const r =
    forced === false
      ? { ok: false, detail: `${provider} fake: forced to fail by this environment.` }
      : fakeProvider(provider, input);
  const ms = Date.now() - t;
  await prisma.a45IntgTestRun.create({
    data: { envId: id, provider, ok: r.ok, detail: r.detail.slice(0, 300), durationMs: ms },
  });
  return { provider, ...r, durationMs: ms, environment: e.name, real: false };
}
export async function runAll(actor: Actor, id: string, now = new Date()) {
  mustBeDev(actor);
  const out = [];
  for (const p of TEST_PROVIDERS) out.push(await run(actor, id, p, "connectivity check", now));
  return {
    passed: out.filter((o) => o.ok).length,
    failed: out.filter((o) => !o.ok).length,
    results: out,
  };
}
export async function list(actor: Actor) {
  mustBeDev(actor);
  return prisma.a45IntgTestEnv.findMany({
    where: { ownerId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}
export async function history(actor: Actor, id: string, limit = 50) {
  mustBeDev(actor);
  await live(actor, id, new Date(0)).catch(async (e) => {
    if ((e as { status?: number }).status !== 410) throw e;
  });
  return prisma.a45IntgTestRun.findMany({
    where: { envId: id },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
export async function revoke(actor: Actor, id: string) {
  mustBeDev(actor);
  const e = await prisma.a45IntgTestEnv.findUnique({ where: { id } });
  if (!e || e.ownerId !== actor.id) return fail(404, "Test environment not found.");
  await prisma.a45IntgTestEnv.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(actor.id, "intg.testenv.revoke", "A45IntgTestEnv", id, {});
  return { revoked: true };
}
