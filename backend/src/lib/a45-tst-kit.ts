// A45 TST — plumbing the fourteen test-pack status services share: find the pack's test file, count its tests, read recorded runs, record a run, run the pack's own request-time checks.
export * from "./a44-kit.js";
import { prisma } from "./prisma.js";
import { fail, audit, j, DEV_ROLES, bounded, type Actor } from "./a44-kit.js";
import { readRel, existsRel, NOT_DEPLOYED } from "./a44-dev-fs.js";
import {
  packOf,
  scanTestSource,
  packVerdict,
  rolesMissing,
  runProblem,
  runChecks,
  checkSummary,
  type Check,
  type RunInput,
} from "./a45-tst-rules.js";

export const mustSeeTests = (a: Actor) => {
  if (!(DEV_ROLES as readonly string[]).includes(a.role))
    fail(403, "Test status is for administrators, QA and auditors.");
};
export const mustRecordTests = (a: Actor) => {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(a.role))
    fail(403, "Only administrators and QA can record a test run.");
};

export async function lastRun(code: string) {
  return prisma.a45TstRun.findFirst({ where: { packCode: code }, orderBy: { createdAt: "desc" } });
}
/** Status of one pack: is the file there, how many tests, which of the roles it must cover it exercises, what the last run said. */
export async function packStatus(
  actor: Actor,
  code: string,
  opts: { black?: boolean; now?: Date } = {},
) {
  mustSeeTests(actor);
  const p = packOf(code);
  if (!p) return fail(404, "Unknown test pack.");
  const src = readRel(p.file);
  const dbSrc = p.dbFile ? readRel(p.dbFile) : null;
  const scan = src ? scanTestSource(src) : null;
  const dbScan = dbSrc ? scanTestSource(dbSrc) : null;
  const run = await lastRun(code);
  const now = opts.now ?? new Date();
  const seen = [...new Set([...(scan?.rolesSeen ?? []), ...(dbScan?.rolesSeen ?? [])])];
  const verdict = packVerdict({
    fileExists: !!src,
    tests: scan?.tests ?? 0,
    lastRun: run
      ? { failed: run.failed, passed: run.passed, at: run.createdAt, source: run.source }
      : null,
    now,
    black: opts.black ?? (!!p.dbFile && !run),
  });
  return {
    code,
    title: p.title,
    file: p.file,
    deployed: !!src,
    note: src ? null : NOT_DEPLOYED,
    tests: scan?.tests ?? 0,
    skipped: scan?.skipped ?? 0,
    dbFile: p.dbFile ?? null,
    dbFileDeployed: p.dbFile ? !!dbSrc : null,
    dbTests: dbScan?.tests ?? 0,
    rolesNeeded: p.roles,
    rolesExercised: seen.filter((r) => p.roles.includes(r)),
    rolesMissing: rolesMissing(p.roles, seen),
    state: verdict.state,
    reason: verdict.reason,
    lastRun: run
      ? {
          at: run.createdAt,
          source: run.source,
          tests: run.tests,
          passed: run.passed,
          failed: run.failed,
          skipped: run.skipped,
          durationMs: run.durationMs,
        }
      : null,
  };
}
export async function recordRun(actor: Actor, code: string, input: RunInput) {
  mustRecordTests(actor);
  if (!packOf(code)) fail(404, "Unknown test pack.");
  const bad = runProblem(input);
  if (bad) fail(400, bad);
  const r = await prisma.a45TstRun.create({
    data: {
      packCode: code,
      source: input.source,
      tests: input.tests,
      passed: input.passed,
      failed: input.failed,
      skipped: input.skipped,
      durationMs: input.durationMs,
      failures: j((input.failures ?? []).slice(0, 50)),
      recordedById: actor.id,
    },
  });
  if (input.failed > 0)
    await prisma.a45TstFinding.create({
      data: {
        packCode: code,
        rule: "run-failed",
        subject: `${input.source} run`,
        detail: `${input.failed} test(s) failed: ${(input.failures ?? [])
          .slice(0, 3)
          .map((f) => f.name)
          .join("; ")}`,
      },
    });
  await audit(actor.id, "tst.run.record", "A45TstRun", r.id, { code, failed: input.failed });
  return r;
}
export async function runHistory(actor: Actor, code: string, limit = 20) {
  mustSeeTests(actor);
  return prisma.a45TstRun.findMany({
    where: { packCode: code },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 200),
  });
}
/** Runs the pack's request-time checks, stores a self-check run and keeps a finding for every failure. */
export async function selfCheck(actor: Actor, code: string, checks: Check[]) {
  mustSeeTests(actor);
  const t0 = Date.now();
  const results = runChecks(checks);
  const s = checkSummary(results);
  if (!results.length) return fail(500, "The pack has no checks.");
  const run = await prisma.a45TstRun.create({
    data: {
      packCode: code,
      source: "self-check",
      tests: s.total,
      passed: s.passed,
      failed: s.failed,
      skipped: 0,
      durationMs: Date.now() - t0,
      failures: j(s.failures.map((f) => ({ name: f.name, message: f.detail ?? "" }))),
      recordedById: actor.id,
    },
  });
  for (const f of s.failures) {
    const open = await prisma.a45TstFinding.findFirst({
      where: { packCode: code, rule: f.name, status: "open" },
    });
    if (!open)
      await prisma.a45TstFinding.create({
        data: {
          packCode: code,
          rule: f.name,
          subject: "self-check",
          detail: (f.detail ?? "failed").slice(0, 500),
        },
      });
  }
  await audit(actor.id, "tst.selfcheck", "A45TstRun", run.id, { code, failed: s.failed });
  return { runId: run.id, ...s, results };
}
export async function findings(actor: Actor, code: string, status = "open") {
  mustSeeTests(actor);
  return prisma.a45TstFinding.findMany({
    where: { packCode: code, status },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function resolveFinding(actor: Actor, id: string) {
  mustRecordTests(actor);
  const f = await prisma.a45TstFinding.findUnique({ where: { id } });
  if (!f) return fail(404, "Finding not found.");
  if (f.status !== "open") return fail(409, "Already resolved.");
  return prisma.a45TstFinding.update({
    where: { id },
    data: { status: "resolved", resolvedById: actor.id, resolvedAt: new Date() },
  });
}
export const sourceLines = (rel: string) =>
  existsRel(rel) ? (readRel(rel) ?? "").split("\n") : [];
export { readRel, existsRel };
