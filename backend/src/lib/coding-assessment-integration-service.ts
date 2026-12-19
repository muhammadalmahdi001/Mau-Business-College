// A42 SKL013 — coding-assessment integration. Admins register an external code-runner (sandbox) endpoint; programming attempts are sent to it as a signed request and results come back through a signed callback. Built end to end but untested against a real runner here, because the sandbox needs an external service and network access.
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma.js";
import { providerProblem, runnerPayload } from "./a42-skl-rules.js";
import { fail, audit, mustBeRole, type Actor } from "./a42-kit.js";
const secret = (ref?: string | null) =>
  (ref ? process.env[ref] : undefined) || process.env.RUNNER_SHARED_SECRET || "";
export const sign = (body: string, key: string) =>
  createHmac("sha256", key).update(body).digest("hex");
export function verifySignature(body: string, sig: string, key: string) {
  if (!key || !sig) return false;
  const a = Buffer.from(sign(body, key)),
    b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function register(
  actor: Actor,
  i: { name: string; endpoint: string; languages?: string[]; secretRef?: string },
) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "ICT_ADMIN"],
    "Only ICT administrators can configure code runners.",
  );
  const bad = providerProblem(i);
  if (bad) return fail(400, bad);
  if (i.secretRef && !/^[A-Z][A-Z0-9_]{2,60}$/.test(i.secretRef))
    return fail(400, "secretRef is the NAME of an environment variable, e.g. RUNNER_SECRET_JUDGE.");
  const row = await prisma.practiceRunnerProvider.upsert({
    where: { name: i.name },
    create: {
      name: i.name,
      endpoint: i.endpoint,
      languages: (i.languages ?? []) as object,
      secretRef: i.secretRef ?? null,
      createdById: actor.id,
    },
    update: {
      endpoint: i.endpoint,
      languages: (i.languages ?? []) as object,
      secretRef: i.secretRef ?? null,
      enabled: true,
    },
  });
  await audit(actor.id, "runner.register", "PracticeRunnerProvider", row.id, { name: i.name });
  return { id: row.id, name: row.name, endpoint: row.endpoint, languages: row.languages };
}
export const providers = async (actor: Actor) => {
  mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"], "Not allowed.");
  return prisma.practiceRunnerProvider.findMany({
    select: {
      id: true,
      name: true,
      endpoint: true,
      languages: true,
      enabled: true,
      lastCheckedAt: true,
      lastStatus: true,
    },
  });
};
export async function setEnabled(actor: Actor, id: string, enabled: boolean) {
  mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"], "Not allowed.");
  return prisma.practiceRunnerProvider.update({ where: { id }, data: { enabled } });
}
export async function dispatch(
  attemptId: string,
  payload: { language: string; source: string } & Record<string, unknown>,
  fetcher: typeof fetch = fetch,
) {
  const p = (await prisma.practiceRunnerProvider.findMany({ where: { enabled: true } })).find(
    (x) =>
      ((x.languages as string[]) ?? []).length === 0 ||
      ((x.languages as string[]) ?? []).includes(payload.language),
  );
  if (!p)
    return {
      sent: false,
      reason: "No code runner is configured for this language; the attempt stays queued.",
    };
  const body = JSON.stringify({
    attemptId,
    ...payload,
    callback: process.env.PUBLIC_API_URL
      ? `${process.env.PUBLIC_API_URL}/api/registry-skl42/runner/callback`
      : null,
  });
  try {
    const res = await fetcher(p.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature": sign(body, secret(p.secretRef)),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    await prisma.practiceRunnerProvider.update({
      where: { id: p.id },
      data: { lastCheckedAt: new Date(), lastStatus: `HTTP ${res.status}` },
    });
    return {
      sent: res.ok,
      reason: res.ok ? null : `Runner answered HTTP ${res.status}; the attempt stays queued.`,
    };
  } catch (e) {
    await prisma.practiceRunnerProvider.update({
      where: { id: p.id },
      data: { lastCheckedAt: new Date(), lastStatus: "unreachable" },
    });
    return {
      sent: false,
      reason: "The code runner could not be reached; the attempt stays queued.",
    };
  }
}
export async function callback(rawBody: string, signature: string, providerName?: string) {
  const providersList = await prisma.practiceRunnerProvider.findMany({
    where: providerName ? { name: providerName } : {},
  });
  if (!providersList.some((p) => verifySignature(rawBody, signature, secret(p.secretRef))))
    return fail(401, "Invalid signature.");
  let body: {
    attemptId?: string;
    results?: { testId: string; passed: boolean; timeMs?: number; error?: string }[];
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return fail(400, "Invalid JSON.");
  }
  if (!body.attemptId || !Array.isArray(body.results))
    return fail(400, "attemptId and results are required.");
  return (await import("./programming-exercise-service.js")).reportResults(
    body.attemptId,
    body.results,
  );
}
export async function requeueStuck(now = new Date(), olderThanMin = 10) {
  const rows = await prisma.practiceAttempt.findMany({
    where: {
      status: "awaiting_runner",
      submittedAt: { lt: new Date(now.getTime() - olderThanMin * 60_000) },
    },
    take: 50,
  });
  const acts = new Map(
    (
      await prisma.practiceActivity.findMany({
        where: { id: { in: rows.map((r) => r.activityId) } },
      })
    ).map((a) => [a.id, a]),
  );
  let n = 0;
  for (const r of rows) {
    const code = String((r.answers as { code?: string }).code ?? "");
    const cfg = (acts.get(r.activityId)?.config ?? {}) as Record<string, unknown>;
    const s = await dispatch(r.id, runnerPayload(code, cfg));
    if (s.sent) n++;
  }
  return { retried: rows.length, sent: n };
}
