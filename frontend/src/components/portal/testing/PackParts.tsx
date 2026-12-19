// A62 TST — the parts every test pack shares: status, self-check, history, findings, details and a place to record a run.
// Real routes, for each pack under /registry-tst45/<slug> or /registry-tst46/<slug>:
//   GET /status, POST /self-check, POST /runs, GET /runs, GET /findings, GET /details.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, Meter, StatusPill, Check } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, LineList } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import type { Pack } from "./packs";
import { routesOf } from "./packRoutes";

export function stateWords(s: string): string {
  const m: Record<string, string> = {
    green: "Passing",
    blue: "Passing and recent",
    yellow: "Needs a fresh run",
    black: "Cannot be run here",
    red: "Failing",
    stale: "Out of date",
    never: "Never run",
  };
  return m[s.toLowerCase()] ?? words(s);
}

/* ---------- status ---------- */

export function PackStatus({ pack, bump }: { pack: Pack; bump?: number }) {
  const q = useGet<unknown>(routesOf(pack.code).status, [bump]);
  return (
    <Loaded q={q}>
      {(raw) => {
        const s = rec(raw);
        const last = rec(s.lastRun);
        const state = str(s.state);
        const missing = asArr<string>(s.rolesMissing).map((x) => str(x));
        const seen = asArr<string>(s.rolesExercised).map((x) => str(x));
        const needed = asArr<string>(s.rolesNeeded).map((x) => str(x));
        const tests = num(s.tests);
        const passed = num(last.passed);
        const ran = num(last.tests);
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <StatusPill status={stateWords(state)} />
              <p className="text-sm text-ink/80">{str(s.reason)}</p>
            </div>
            {s.deployed === false && (
              <Banner tone="warn" title="The test file is not in this deployment">
                {str(
                  s.note,
                  "The test source is not shipped with the server, so only the request-time checks can run.",
                )}
              </Banner>
            )}
            <Stats>
              <Stat
                label="Tests in the file"
                value={tests}
                hint={s.skipped ? `${num(s.skipped)} skipped` : undefined}
              />
              <Stat
                label="Database tests"
                value={s.dbFile ? num(s.dbTests) : "None"}
                hint={
                  s.dbFile ? (s.dbFileDeployed ? "file present" : "file not deployed") : undefined
                }
              />
              <Stat
                label="Last run"
                value={last.at ? when(str(last.at)) : "Never"}
                hint={str(last.source) ? `by ${str(last.source)}` : undefined}
              />
              <Stat
                label="Last result"
                value={ran ? `${passed}/${ran}` : "—"}
                tone={ran ? (num(last.failed) ? "danger" : "ok") : "neutral"}
                hint={ran ? `${num(last.failed)} failed, ${num(last.skipped)} skipped` : undefined}
              />
            </Stats>
            {ran > 0 && (
              <Meter
                label={`${passed} of ${ran} tests passed`}
                value={passed}
                max={ran}
                tone={num(last.failed) ? "danger" : "ok"}
              />
            )}
            {needed.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">Roles the tests should exercise</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {needed.map((r) => (
                    <li
                      key={r}
                      className={`border px-2 py-0.5 text-xs ${seen.includes(r) ? "border-forest/40 bg-forest/5" : "border-red-300 bg-red-50"}`}
                    >
                      {words(r)} {seen.includes(r) ? "✓" : "— missing"}
                    </li>
                  ))}
                </ul>
                {missing.length > 0 && (
                  <p className="mt-1 text-xs text-red-700">
                    No test signs in as {missing.map(words).join(", ")} yet.
                  </p>
                )}
              </div>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- self-check ---------- */

export function SelfCheck({ pack, onDone }: { pack: Pack; onDone: () => void }) {
  const r = useResult<unknown>();
  const d = rec(r.data);
  const results = asArr<Rec>(d.results);
  const failed = results.filter(
    (x) =>
      x.ok === false ||
      x.passed === false ||
      (str(x.detail) !== "" && x.ok !== true && x.passed !== true),
  );
  return (
    <Section
      title="Run the checks now"
      note="These checks run on the server in a moment and need no setup. A run is saved and every failure becomes a finding."
      action={
        <Go
          busy={r.busy}
          onClick={async () => {
            if (await r.run(routesOf(pack.code).selfCheck, "POST")) onDone();
          }}
        >
          Run self-check
        </Go>
      }
    >
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <div className="space-y-2">
          <Stats>
            <Stat label="Checks" value={num(d.total)} />
            <Stat label="Passed" value={num(d.passed)} tone="ok" />
            <Stat label="Failed" value={num(d.failed)} tone={num(d.failed) ? "danger" : "ok"} />
            <Stat label="Took" value={`${num(d.durationMs)} ms`} />
          </Stats>
          {results.length > 0 && (
            <ul className="space-y-1 text-sm" aria-label="Check results">
              {results.map((x, i) => {
                const bad =
                  x.ok === false ||
                  x.passed === false ||
                  (!!str(x.detail) && x.ok !== true && x.passed !== true);
                return (
                  <li
                    key={i}
                    className={`flex items-start gap-2 border p-2 ${bad ? "border-red-300 bg-red-50/40" : "border-line"}`}
                  >
                    <span aria-hidden>{bad ? "✗" : "✓"}</span>
                    <span>
                      <span className="font-medium">{str(x.name)}</span>
                      {str(x.detail) && (
                        <span className="block text-xs text-ink/70">{str(x.detail)}</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {failed.length === 0 && num(d.total) > 0 && (
            <p className="text-sm text-forest">Every check passed.</p>
          )}
        </div>
      )}
    </Section>
  );
}

/* ---------- history ---------- */

export function PackRuns({ pack, bump }: { pack: Pack; bump?: number }) {
  const [limit, setLimit] = useState("20");
  const q = useGet<unknown>(`${routesOf(pack.code).runs}?limit=${limit}`, [bump, limit]);
  return (
    <Section
      title="Run history"
      note="Newest first. Self-checks run on the server; other sources are recorded from a test run."
      action={
        <Segmented
          name="How many runs"
          value={limit}
          onChange={setLimit}
          options={[
            { id: "10", label: "10" },
            { id: "20", label: "20" },
            { id: "50", label: "50" },
            { id: "200", label: "All" },
          ]}
        />
      }
    >
      <Loaded q={q}>
        {(d) => {
          const rows = asArr<Rec>(d);
          if (!rows.length)
            return (
              <p className="text-sm text-ink/60">No run has been recorded for this pack yet.</p>
            );
          const passRate = rows.filter((r) => num(r.failed) === 0).length;
          return (
            <div className="space-y-2">
              <p className="text-xs text-ink/60">
                {passRate} of {rows.length} runs had no failures.
              </p>
              <RunTrend rows={rows} />
              <AutoTable
                caption="Test runs"
                rows={rows.map((r) => ({
                  when: when(str(r.createdAt)),
                  source: str(r.source),
                  tests: r.tests,
                  passed: r.passed,
                  failed: r.failed,
                  skipped: r.skipped,
                  took: `${num(r.durationMs)} ms`,
                }))}
                only={["when", "source", "tests", "passed", "failed", "skipped", "took"]}
                heads={{ when: "When", source: "Source" }}
                max={7}
              />
              {rows.some((r) => asArr(r.failures).length > 0) && (
                <details className="text-sm">
                  <summary className="min-h-[44px] cursor-pointer py-2">
                    Show what failed in each run
                  </summary>
                  <ul className="space-y-2">
                    {rows
                      .filter((r) => asArr(r.failures).length > 0)
                      .slice(0, 10)
                      .map((r) => (
                        <li key={str(r.id)} className="border border-line p-2">
                          <p className="text-xs text-ink/60">
                            {when(str(r.createdAt))} · {str(r.source)}
                          </p>
                          <ul className="mt-1 list-disc pl-5">
                            {asArr<Rec>(r.failures).map((f, i) => (
                              <li key={i}>
                                <span className="font-medium">{str(f.name)}</span> —{" "}
                                {str(f.message)}
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}

function RunTrend({ rows }: { rows: Rec[] }) {
  const ordered = useMemo(() => [...rows].reverse().slice(-30), [rows]);
  const top = Math.max(1, ...ordered.map((r) => num(r.tests)));
  return (
    <div
      role="img"
      aria-label={`Pass and fail counts for the last ${ordered.length} runs`}
      className="flex h-20 items-end gap-1 border border-line bg-white p-2"
    >
      {ordered.map((r, i) => {
        const p = (num(r.passed) / top) * 100;
        const f = (num(r.failed) / top) * 100;
        return (
          <div
            key={str(r.id) || i}
            className="flex w-3 flex-col justify-end"
            title={`${when(str(r.createdAt))}: ${num(r.passed)} passed, ${num(r.failed)} failed`}
          >
            <div className="bg-red-600" style={{ height: `${f}%` }} />
            <div className="bg-forest" style={{ height: `${p}%` }} />
          </div>
        );
      })}
    </div>
  );
}

/* ---------- findings ---------- */

export function PackFindings({ pack, bump }: { pack: Pack; bump?: number }) {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const q = useGet<unknown>(`${routesOf(pack.code).findings}?status=${status}`, [bump, status]);
  return (
    <Section
      title="Findings"
      note="A finding is opened when a check fails or a run reports failures. Fixing the cause and running again is how it clears."
      action={
        <Segmented
          name="Finding status"
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved" },
          ]}
        />
      }
    >
      <Loaded q={q}>
        {(d) => {
          const rows = asArr<Rec>(d);
          if (!rows.length)
            return (
              <p className="text-sm text-ink/60">
                {status === "open"
                  ? "Nothing is open. Every failure so far has been dealt with."
                  : "No finding has been resolved yet."}
              </p>
            );
          return (
            <ul className="space-y-2">
              {rows.map((f) => (
                <li
                  key={str(f.id)}
                  className={`border p-3 text-sm ${status === "open" ? "border-red-300 bg-red-50/40" : "border-line"}`}
                >
                  <p className="font-medium">{str(f.rule)}</p>
                  <p className="text-ink/80">{str(f.detail)}</p>
                  <p className="mt-1 text-xs text-ink/60">
                    {str(f.subject)} · opened {when(str(f.createdAt))}
                    {f.resolvedAt ? ` · resolved ${when(str(f.resolvedAt))}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
    </Section>
  );
}

/* ---------- details ---------- */

export function PackDetails({ pack }: { pack: Pack }) {
  const q = useGet<unknown>(routesOf(pack.code).details);
  return (
    <Section
      title="What this pack checks"
      note="The request-time checks the self-check runs, and what a full run needs."
    >
      <Loaded q={q}>
        {(raw) => {
          const d = rec(raw);
          const checks = asArr<string>(d.checks).map((x) => str(x));
          return (
            <div className="space-y-2 text-sm">
              {d.black === true && (
                <Banner tone="warn" title="This pack cannot be fully run on the server">
                  {str(d.needs, pack.needs ?? "It needs something outside the server.")}
                </Banner>
              )}
              {d.black !== true && !!str(d.needs) && (
                <p className="text-ink/80">Needs: {str(d.needs)}</p>
              )}
              <ol className="list-decimal space-y-1 pl-5">
                {checks.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ol>
              {checks.length === 0 && <ResultView data={d} />}
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}

/* ---------- record a run ---------- */

export function RecordRun({ pack, onDone }: { pack: Pack; onDone: () => void }) {
  const [source, setSource] = useState("");
  const [tests, setTests] = useState("");
  const [passed, setPassed] = useState("");
  const [failed, setFailed] = useState("0");
  const [skipped, setSkipped] = useState("0");
  const [seconds, setSeconds] = useState("");
  const [names, setNames] = useState<string[]>([]);
  const [same, setSame] = useState(true);
  const act = useAction(onDone);
  const t = whole(tests),
    p = whole(passed),
    f = whole(failed),
    s = whole(skipped),
    sec = Number(seconds);
  const problem =
    source.trim().length < 2
      ? "Say where the run came from (for example vitest or ci)."
      : t === null || p === null || f === null || s === null
        ? "Fill in how many tests ran, passed, failed and were skipped."
        : [t, p, f, s].some((n) => (n as number) < 0)
          ? "Counts cannot be negative."
          : p + f + s !== t
            ? `Passed + failed + skipped is ${p + f + s}, but tests run is ${t}.`
            : !Number.isFinite(sec) || sec < 0 || seconds.trim() === ""
              ? "Enter how long the run took in seconds."
              : f > 0 && !names.some((n) => n.trim())
                ? "List at least the name of one failed test."
                : "";
  const failures = names
    .filter((n) => n.trim())
    .slice(0, 50)
    .map((n) => {
      const [name, ...rest] = n.split(" — ");
      return {
        name: name.trim().slice(0, 200),
        message: (rest.join(" — ") || "failed").slice(0, 1000),
      };
    });
  return (
    <FormCard
      title="Record a run from your test tool"
      note={`Use this after running the ${pack.title.toLowerCase()} tests outside the server (a terminal, a browser run or CI). Only administrators and QA can record.`}
      submit="Record this run"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            routesOf(pack.code).record,
            "POST",
            {
              source: source.trim().slice(0, 12),
              tests: t,
              passed: p,
              failed: f,
              skipped: s,
              durationMs: Math.round(sec * 1000),
              ...(failures.length ? { failures } : {}),
            },
            "Run recorded.",
          )
        ) {
          setTests("");
          setPassed("");
          setFailed("0");
          setSkipped("0");
          setSeconds("");
          setNames([]);
        }
      }}
    >
      <Field
        label="Where did it run?"
        value={source}
        onChange={setSource}
        max={12}
        hint="A short word such as vitest, ci or browser."
      />
      <div className="flex flex-wrap gap-3">
        <NumBox
          label="Tests run"
          value={tests}
          onChange={(v) => {
            setTests(v);
            if (same && whole(v) !== null && whole(failed) !== null)
              setPassed(
                String(
                  Math.max(
                    0,
                    (whole(v) as number) - (whole(failed) as number) - (whole(skipped) ?? 0),
                  ),
                ),
              );
          }}
          min={0}
        />
        <NumBox
          label="Passed"
          value={passed}
          onChange={(v) => {
            setPassed(v);
            setSame(false);
          }}
          min={0}
        />
        <NumBox label="Failed" value={failed} onChange={setFailed} min={0} />
        <NumBox label="Skipped" value={skipped} onChange={setSkipped} min={0} />
        <NumBox label="Seconds taken" value={seconds} onChange={setSeconds} min={0} step={0.1} />
      </div>
      <Check label="Work out “passed” from the other counts" checked={same} onChange={setSame} />
      {(whole(failed) ?? 0) > 0 && (
        <LineList
          label="Failed tests"
          items={names}
          onChange={setNames}
          max={50}
          placeholder="Test name — what went wrong"
          addLabel="Add a failed test"
          hint="Write the name, then a dash and the message if you have one."
        />
      )}
    </FormCard>
  );
}
