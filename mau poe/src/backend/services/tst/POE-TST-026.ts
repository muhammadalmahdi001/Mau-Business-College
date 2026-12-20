import { createHash } from "node:crypto";
import { defineService, ensure, needRt, notFound, PoeError } from "../../core/service";
import { callIntegration } from "../../runtime/integration";
import { C3 } from "../../runtime/collections";

export interface HostTestRun {
  id: string;
  startedAt: string;
  finishedAt?: string;
  suites: string[];
  subsystemVersion: string;
  remoteRunId?: string;
  status: "requested" | "running" | "passed" | "failed" | "incomplete" | "unreachable";
  total?: number;
  passed?: number;
  failed?: number;
  skipped?: number;
  failures?: Array<{ name: string; error?: string }>;
  skippedNames?: string[];
  problems: string[];
  responseSha256?: string;
}
type In =
  | {
      op: "run";
      suites: string[];
      subsystemVersion?: string;
      maxPolls?: number;
      pollEverySec?: number;
    }
  | { op: "status"; id: string }
  | { op: "history" };
/**
 * Runs the host LMS's own regression tests against the subsystem as it will be installed, through the host's test-runner API
 * (integration 'host_tests': POST /runs {suites, subsystemVersion} then GET /runs/{id}). A run is recorded as PASSED only when the
 * host's answer is complete and consistent (total = passed + failed + skipped, no failures, at least one test, every requested suite
 * reported); an unreachable host, an incomplete answer or a run that did not finish is recorded as exactly that, never as passed. Skipped
 * and failed tests are kept by name. Written against a mock test runner; the real host runner has not been available, so this is
 * marked black until it is run once against the host's repository.
 */
export default defineService<In, any>(
  {
    code: "POE-TST-026",
    name: "Run relevant existing LMS regression tests",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const col = C3.hostTests;
    const all = () =>
      rt.store
        .list<HostTestRun>(col)
        .map((x) => x.doc)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    if (i.op === "history") return { runs: all() };
    if (i.op === "status") {
      const r = rt.store.get<HostTestRun>(col, i.id);
      if (!r) throw notFound("run not found");
      return r;
    }
    ensure(
      Array.isArray(i.suites) &&
        i.suites.length > 0 &&
        i.suites.every((s) => /^[\w./-]{1,100}$/.test(s)),
      "name the host suites to run (letters, digits, . / _ -)",
    );
    const suites = [...new Set(i.suites)];
    const now = ctx.now().toISOString();
    const id = `HT-${String(rt.store.nextSeq("hosttest.seq")).padStart(5, "0")}`;
    const version = i.subsystemVersion ?? "unversioned";
    const run: HostTestRun = {
      id,
      startedAt: now,
      suites,
      subsystemVersion: version,
      status: "requested",
      problems: [],
    };
    rt.store.put(col, id, run);
    const save = (p: Partial<HostTestRun>) => {
      Object.assign(run, p);
      rt.store.put(col, id, { ...run });
    };
    const fail = (status: HostTestRun["status"], why: string) => {
      save({ status, finishedAt: ctx.now().toISOString(), problems: [...run.problems, why] });
      rt.audit({
        actor: ctx.actor.id,
        action: "hosttests.not_passed",
        entity: "hosttests",
        entityId: id,
        data: { status, why },
      });
      return run;
    };
    let start;
    try {
      start = await callIntegration<{ id?: string }>(rt, "host_tests", {
        method: "POST",
        path: "runs",
        body: { suites, subsystemVersion: version, source: "poe" },
        idempotencyKey: createHash("sha256")
          .update(`${id}|${suites.join(",")}|${version}`)
          .digest("hex"),
      });
    } catch (e: any) {
      if (e instanceof PoeError && e.code === "NOT_CONFIGURED") {
        save({
          status: "unreachable",
          finishedAt: now,
          problems: ["the host test runner is not configured (integration host_tests)"],
        });
        throw e;
      }
      return fail(
        "unreachable",
        `could not call the host test runner: ${String(e?.message ?? e).slice(0, 160)}`,
      );
    }
    if (!start.ok || !start.body?.id)
      return fail(
        "unreachable",
        `the host test runner refused or did not accept the run (HTTP ${start.status}${start.error ? `, ${start.error}` : ""})`,
      );
    save({ remoteRunId: String(start.body.id), status: "running" });
    const polls = Math.min(i.maxPolls ?? 20, 120);
    for (let k = 0; k < polls; k++) {
      const r = await callIntegration<any>(rt, "host_tests", {
        path: `runs/${encodeURIComponent(run.remoteRunId!)}`,
      });
      if (!r.ok) {
        if (r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status))
          return fail("unreachable", `the host test runner answered HTTP ${r.status} for the run`);
        await new Promise((ok) => setTimeout(ok, (i.pollEverySec ?? 0) * 1000));
        continue;
      }
      const b = r.body;
      const sha = createHash("sha256").update(JSON.stringify(b)).digest("hex");
      if (b?.state === "running" || b?.state === "queued") {
        await new Promise((ok) => setTimeout(ok, (i.pollEverySec ?? 0) * 1000));
        continue;
      }
      const problems: string[] = [];
      const n = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);
      const total = n(b?.total),
        passed = n(b?.passed),
        failed = n(b?.failed),
        skipped = n(b?.skipped);
      if (b?.state !== "finished")
        problems.push(`the host reported state '${b?.state}', not 'finished'`);
      if ([total, passed, failed, skipped].some((x) => x === null))
        problems.push("the host answer is missing a count (total, passed, failed, skipped)");
      else {
        if (total === 0) problems.push("the host ran no tests");
        if (total !== passed! + failed! + skipped!)
          problems.push(
            `the counts do not add up: ${passed} + ${failed} + ${skipped} is not ${total}`,
          );
      }
      const reported = new Set<string>(
        (Array.isArray(b?.suites) ? b.suites : []).map((s: any) => String(s.name ?? s)),
      );
      const missing = suites.filter((s) => !reported.has(s));
      if (missing.length) problems.push(`these suites were not reported: ${missing.join(", ")}`);
      const failures = (Array.isArray(b?.failures) ? b.failures : []).map((f: any) => ({
        name: String(f.name ?? "?"),
        error: f.error ? String(f.error).slice(0, 300) : undefined,
      }));
      if (failed && failures.length !== failed)
        problems.push(`the host says ${failed} failed but lists ${failures.length}`);
      const status: HostTestRun["status"] =
        (failed ?? 0) > 0 ? "failed" : problems.length ? "incomplete" : "passed";
      save({
        status,
        finishedAt: ctx.now().toISOString(),
        total: total ?? undefined,
        passed: passed ?? undefined,
        failed: failed ?? undefined,
        skipped: skipped ?? undefined,
        failures,
        skippedNames: Array.isArray(b?.skippedNames)
          ? b.skippedNames.map(String).slice(0, 200)
          : [],
        problems,
        responseSha256: sha,
      });
      rt.audit({
        actor: ctx.actor.id,
        action: `hosttests.${status}`,
        entity: "hosttests",
        entityId: id,
        data: { total, failed, skipped },
      });
      rt.bus.publish("qa.hosttests_finished", { id, status }, { actor: ctx.actor.id });
      return run;
    }
    return fail("incomplete", `the host test runner did not finish within ${polls} check(s)`);
  },
);
