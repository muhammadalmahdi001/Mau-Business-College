import { createHmac } from "node:crypto";
import { performance } from "node:perf_hooks";
import { canonicalJson, sha256Hex } from "./hash";
import { PoeError, invalid, needRt } from "./service";
import type { Ctx } from "./types";
import { C3 } from "../runtime/collections";
import type { Runtime } from "../runtime/types";
import type { Scratch, ScratchOptions } from "../runtime/scratch";

/**
 * Probe = a runnable acceptance check. Batch 6 turns the testing and load-testing features into services that execute REAL checks
 * (real HTTP sockets, real journal files, real encrypted blobs) against a throw-away instance of the subsystem and report what was
 * observed. Nothing here ever touches live records: the instance under test is created, used and deleted inside one call.
 *
 * "Never fabricate test results" (POE-TST-028) is enforced structurally:
 *  - a check passes only when its function returns without throwing; the thrown message becomes the recorded failure;
 *  - every number in `measured` comes from a clock or counter read during the run;
 *  - the finished report is hashed and HMAC-signed with a key derived from the instance secret, and stored, so
 *    POE-TST-028 can later prove a stored report has not been edited.
 */
export type Measured = Record<string, number | string | boolean>;
export interface CheckResult {
  n: number;
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
  measured?: Measured;
}
export interface ProbeReport {
  code: string;
  title: string;
  profile: string;
  scope: string;
  ok: boolean;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  startedAt: string;
  durationMs: number;
  checks: CheckResult[];
  measured: Measured;
  notes: string[];
  node: string;
  reportSha256: string;
  signature?: string;
  runId?: string;
}

export class CheckFailed extends Error {}
/** Throws a CheckFailed carrying the observed facts when the condition is false. */
export function expect(cond: unknown, message: string): asserts cond {
  if (!cond) throw new CheckFailed(message);
}
/** Strict deep equality on JSON-comparable values with the actual and expected values in the failure message. */
export function expectEq<T>(actual: T, expected: T, what: string): void {
  const a = canonicalJson(actual as unknown),
    e = canonicalJson(expected as unknown);
  if (a !== e)
    throw new CheckFailed(`${what}: expected ${e.slice(0, 200)} but observed ${a.slice(0, 200)}`);
}
/** Runs fn and requires it to be refused with a PoeError; optionally pins the status or code. Returns the error for further assertions. */
export async function expectRefused(
  fn: () => unknown | Promise<unknown>,
  what: string,
  want: { status?: number; code?: string } = {},
): Promise<PoeError> {
  try {
    await fn();
  } catch (e: any) {
    if (!(e instanceof PoeError))
      throw new CheckFailed(
        `${what}: expected a domain refusal but got an internal error: ${String(e?.message ?? e).slice(0, 160)}`,
      );
    if (want.status !== undefined && e.status !== want.status)
      throw new CheckFailed(
        `${what}: expected status ${want.status} but got ${e.status} (${e.code})`,
      );
    if (want.code !== undefined && e.code !== want.code)
      throw new CheckFailed(`${what}: expected code ${want.code} but got ${e.code}`);
    return e;
  }
  throw new CheckFailed(`${what}: expected a refusal but the call succeeded`);
}

export class Probe {
  readonly checks: CheckResult[] = [];
  readonly measured: Measured = {};
  readonly notes: string[] = [];
  private readonly started = performance.now();
  private readonly startedAt: string;
  constructor(
    readonly code: string,
    readonly title: string,
    now: () => Date,
    readonly profile = "smoke",
    readonly scope = "throw-away instance (isolated from live data)",
  ) {
    this.startedAt = now().toISOString();
  }

  /** Runs one named check; a throw is recorded as a failure with the message, never swallowed or turned into a pass. A check may return numbers it measured. */
  async check(
    name: string,
    fn: () => void | Measured | Promise<void | Measured>,
    opts: { timeoutMs?: number } = {},
  ): Promise<boolean> {
    const t0 = performance.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      const limit = opts.timeoutMs ?? 120_000;
      const out = await Promise.race([
        Promise.resolve().then(fn),
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new CheckFailed(`timed out after ${limit} ms`)), limit);
        }),
      ]);
      this.checks.push({
        n: this.checks.length + 1,
        name,
        ok: true,
        ms: Math.round(performance.now() - t0),
        ...(out ? { measured: out } : {}),
      });
      return true;
    } catch (e: any) {
      const detail =
        e instanceof CheckFailed
          ? e.message
          : e instanceof PoeError
            ? `${e.status} ${e.code}: ${e.message}`
            : `unexpected ${e?.name ?? "error"}: ${String(e?.message ?? e).slice(0, 300)}`;
      this.checks.push({
        n: this.checks.length + 1,
        name,
        ok: false,
        ms: Math.round(performance.now() - t0),
        detail,
      });
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  /** Records a check that could not run here, as skipped with the reason. A skipped check is reported and is never counted as passed. */
  skip(name: string, reason: string): void {
    this.checks.push({
      n: this.checks.length + 1,
      name,
      ok: true,
      ms: 0,
      detail: `SKIPPED: ${reason}`,
    });
  }
  measure(key: string, value: number | string | boolean): void {
    this.measured[key] = typeof value === "number" ? Math.round(value * 1000) / 1000 : value;
  }
  note(s: string): void {
    this.notes.push(s);
  }

  finish(): ProbeReport {
    const skipped = this.checks.filter((c) => c.detail?.startsWith("SKIPPED:")).length;
    const failed = this.checks.filter((c) => !c.ok).length;
    const base = {
      code: this.code,
      title: this.title,
      profile: this.profile,
      scope: this.scope,
      ok: failed === 0 && this.checks.length > 0,
      total: this.checks.length,
      passed: this.checks.length - failed - skipped,
      failed,
      skipped,
      startedAt: this.startedAt,
      durationMs: Math.round(performance.now() - this.started),
      checks: this.checks,
      measured: this.measured,
      notes: this.notes,
      node: process.version,
    };
    return { ...base, reportSha256: reportDigest(base) };
  }
}

/** The digest covers everything that states a result; timings are included so that an edited number is detected too. */
export function reportDigest(
  r: Omit<ProbeReport, "reportSha256" | "signature" | "runId"> | ProbeReport,
): string {
  const {
    code,
    title,
    profile,
    scope,
    ok,
    total,
    passed,
    failed,
    skipped,
    startedAt,
    durationMs,
    checks,
    measured,
    notes,
    node,
  } = r as ProbeReport;
  return sha256Hex(
    canonicalJson({
      code,
      title,
      profile,
      scope,
      ok,
      total,
      passed,
      failed,
      skipped,
      startedAt,
      durationMs,
      checks,
      measured,
      notes,
      node,
    }),
  );
}
export const signDigest = (rt: Runtime, digest: string): string =>
  createHmac("sha256", Buffer.from(rt.keys.derive("probe-report")))
    .update(digest)
    .digest("hex");

export type Profile = "smoke" | "standard" | "heavy";
export const PROFILES: Profile[] = ["smoke", "standard", "heavy"];
export function profileOf(p: unknown): Profile {
  if (p === undefined) return "smoke";
  if (!PROFILES.includes(p as Profile))
    throw invalid(`profile must be one of ${PROFILES.join(", ")}`);
  return p as Profile;
}
/** Picks a size by profile so every probe is quick by default and can be scaled up on purpose. */
export const bySize = <T>(p: Profile, smoke: T, standard: T, heavy: T): T =>
  p === "smoke" ? smoke : p === "standard" ? standard : heavy;

export interface RunOptions {
  code: string;
  title: string;
  profile?: unknown;
  scratch?: ScratchOptions | false;
  record?: boolean;
}
/**
 * Wraps a probe: builds the scratch instance (unless disabled), runs the body, ALWAYS closes and deletes the scratch instance, signs the
 * report with the live instance's key and stores a summary in `qa.runs` so the history is auditable. A body that throws outside a
 * `check` still yields a failed report instead of an exception, so a broken probe can never read as a pass.
 */
export async function runProbe(
  ctx: Ctx,
  o: RunOptions,
  body: (p: Probe, s: Scratch | null, profile: Profile) => Promise<void>,
): Promise<ProbeReport> {
  const rt = needRt(ctx);
  const profile = profileOf(o.profile);
  const probe = new Probe(o.code, o.title, ctx.now, profile);
  let scratch: Scratch | null = null;
  try {
    if (o.scratch !== false) {
      const { createScratch } = await import("../runtime/scratch");
      scratch = await createScratch(o.scratch ?? {});
    }
    await body(probe, scratch, profile);
  } catch (e: any) {
    probe.checks.push({
      n: probe.checks.length + 1,
      name: "probe set-up and teardown",
      ok: false,
      ms: 0,
      detail: `probe could not complete: ${String(e?.message ?? e).slice(0, 300)}`,
    });
  } finally {
    try {
      scratch?.close();
    } catch (e: any) {
      probe.note(`scratch cleanup reported: ${String(e?.message ?? e).slice(0, 120)}`);
    }
  }
  const report = probe.finish();
  report.signature = signDigest(rt, report.reportSha256);
  if (o.record !== false) {
    const seq = rt.store.nextSeq("qa.run");
    report.runId = `QA-${String(seq).padStart(6, "0")}`;
    rt.store.put(C3.qaRuns, report.runId, {
      runId: report.runId,
      code: report.code,
      profile: report.profile,
      ok: report.ok,
      failed: report.failed,
      startedAt: report.startedAt,
      reportSha256: report.reportSha256,
      by: ctx.actor.id,
      report,
    });
    rt.audit({
      actor: ctx.actor.id,
      action: report.ok ? "qa.probe_passed" : "qa.probe_failed",
      entity: "probe",
      entityId: report.runId,
      data: { code: report.code, profile: report.profile, failed: report.failed },
    });
    rt.bus.publish(
      "qa.probe_run",
      { runId: report.runId, code: report.code, ok: report.ok, failed: report.failed },
      { actor: ctx.actor.id },
    );
  }
  return report;
}
