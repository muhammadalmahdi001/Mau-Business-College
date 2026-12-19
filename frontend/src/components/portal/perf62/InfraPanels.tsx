// A62 PERF — whether the system is ready to grow and ship: the release gate, recovery trends, the job queue, scaling, load balancing, CDN, sessions, autoscaling and replication.
// Real routes (under /registry-perf40): POST /gate, GET /gate/release-ready, GET /gate/history, POST|GET /dr-validation, GET|POST /queue-priority,
// POST /scaling/check, GET /scaling/runs, POST /balancer/generate, POST /balancer/verify, GET /balancer/runs, GET /cdn/plan, POST /cdn/check, POST /cdn/check-response,
// POST /scaling-validation, POST|GET /session-audit, POST /autoscaling, POST /replication/check (full paths in perfRoutes.ts).
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, RowGrid } from "../ui60";
import { AutoTable, saveText } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { PERF } from "./perfRoutes";

const verdict = (d: Rec) =>
  typeof d.pass === "boolean"
    ? d.pass
    : typeof d.ok === "boolean"
      ? d.ok
      : typeof d.passed === "boolean"
        ? d.passed
        : typeof d.ready === "boolean"
          ? d.ready
          : null;
const problemsOf = (d: Rec) =>
  asArr<unknown>(d.problems ?? d.reasons ?? d.failures ?? d.blockers).map((x) =>
    typeof x === "string" ? x : str(rec(x).message ?? rec(x).name),
  );

function Outcome({ d, good, bad }: { d: Rec; good: string; bad: string }) {
  const v = verdict(d);
  const p = problemsOf(d);
  if (v === null) return <ResultView data={d} />;
  return (
    <div className="space-y-2">
      <Banner tone={v ? "ok" : "danger"} title={v ? good : bad}>
        {p.length ? (
          <ul className="list-disc pl-5">
            {p.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        ) : (
          str(d.summary ?? d.message)
        )}
      </Banner>
      <ResultView
        data={d}
        skip={[
          "pass",
          "ok",
          "passed",
          "ready",
          "problems",
          "reasons",
          "failures",
          "blockers",
          "summary",
          "message",
        ]}
      />
    </div>
  );
}

/* ---------- release gate ---------- */

export function GatePanel() {
  const ready = useGet<unknown>(PERF.releaseReady);
  const [name, setName] = useState("");
  const [run, setRun] = useState("");
  const hist = useGet<unknown>(`${PERF.gateHistory}?name=${encodeURIComponent(name)}`, [name]);
  const g = useResult<unknown>();
  const d = rec(ready.data);
  const rows = asArr<Rec>(hist.data);
  return (
    <div className="space-y-4">
      <Section
        title="Is the system ready to release?"
        note="Ready only when the latest load, stress, endurance, exam and live-class runs have all passed."
        action={
          <Go quiet onClick={ready.reload}>
            Check again
          </Go>
        }
      >
        <Loaded q={ready}>
          {() => (
            <Outcome
              d={d}
              good="Performance says: ready to release"
              bad="Performance says: not ready"
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Judge one recorded run against the gate"
        note="Paste the run reference shown after you recorded a result."
        submit="Judge it"
        busy={g.busy}
        err={g.err}
        disabled={run.trim().length < 3}
        onSubmit={() => void g.run(PERF.gate, "POST", { runId: run.trim() })}
      >
        <Field label="Run reference" value={run} onChange={setRun} max={60} />
        {g.data !== null && (
          <Outcome d={rec(g.data)} good="This run passed the gate" bad="This run failed the gate" />
        )}
      </FormCard>
      <Section
        title="Past gate decisions"
        action={<Field label="Only this test" value={name} onChange={setName} max={40} />}
      >
        <Loaded q={hist}>
          {() =>
            rows.length ? (
              <AutoTable
                caption="Gate history"
                rows={rows.map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
                only={["when", "name", "pass", "p95", "errorPct"]}
                max={5}
              />
            ) : (
              <p className="text-sm text-ink/60">No run has been judged yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- recovery trend and the queue ---------- */

export function RecoveryPanel() {
  const [ex, setEx] = useState("");
  const [svc, setSvc] = useState("");
  const trend = useGet<unknown>(`${PERF.drTrend}?service=${encodeURIComponent(svc)}`, [svc]);
  const r = useResult<unknown>();
  const rows = asArr<Rec>(rec(trend.data).points ?? rec(trend.data).runs ?? trend.data);
  const top = Math.max(1, ...rows.map((x) => num(x.recoveryMinutes ?? x.minutes ?? x.rto)));
  return (
    <div className="space-y-4">
      <FormCard
        title="Check a recovery exercise against the targets"
        note="Use the code of an exercise recorded in the recovery desk."
        submit="Validate"
        busy={r.busy}
        err={r.err}
        disabled={ex.trim().length < 3}
        onSubmit={() => void r.run(PERF.drValidate, "POST", { exerciseId: ex.trim() })}
      >
        <Field label="Exercise code" value={ex} onChange={setEx} max={60} />
        {r.data !== null && (
          <Outcome
            d={rec(r.data)}
            good="The recovery met the targets"
            bad="The recovery missed the targets"
          />
        )}
      </FormCard>
      <Section
        title="Recovery time over the last exercises"
        action={<Field label="Only this service" value={svc} onChange={setSvc} max={40} />}
      >
        <Loaded q={trend}>
          {() =>
            rows.length ? (
              <>
                <ul className="space-y-1" aria-label="Recovery times">
                  {rows.map((x, i) => (
                    <li key={i}>
                      <div className="flex justify-between text-xs">
                        <span>
                          {str(x.service ?? x.name)} · {when(str(x.createdAt ?? x.at))}
                        </span>
                        <span>{num(x.recoveryMinutes ?? x.minutes ?? x.rto)} min</span>
                      </div>
                      <div className="h-2 bg-line">
                        <div
                          className="h-2 bg-navy"
                          style={{
                            width: `${(num(x.recoveryMinutes ?? x.minutes ?? x.rto) / top) * 100}%`,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-ink/60">No exercise has been validated yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function QueuePanel() {
  const q = useGet<unknown>(PERF.queue);
  const [pri, setPri] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  const d = rec(q.data);
  const jobs = asArr<Rec>(d.jobs ?? d.waiting ?? d.items);
  return (
    <Section
      title="Background jobs waiting"
      note="Higher priority runs first. Change a job's priority to let something important jump the queue."
      action={
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      }
    >
      <Loaded q={q}>
        {() => (
          <>
            <Stats>
              <Stat
                label="Waiting"
                value={num(
                  d.waiting && !Array.isArray(d.waiting) ? d.waiting : d.total,
                  jobs.length,
                )}
              />
              <Stat label="Running" value={num(d.running)} />
              <Stat label="Failed" value={num(d.failed)} tone={num(d.failed) ? "warn" : "ok"} />
            </Stats>
            <ItemList
              rows={jobs}
              empty="No jobs are waiting."
              title={(r) => words(str(r.name ?? r.queue))}
              meta={(r) => [
                { k: "Priority", v: String(num(r.priority)) },
                { k: "Waiting since", v: when(str(r.createdAt)) },
              ]}
              actions={(r) => (
                <span className="flex flex-wrap items-end gap-2">
                  <NumBox
                    label="New priority"
                    value={pri[str(r.id)] ?? ""}
                    onChange={(v) => setPri({ ...pri, [str(r.id)]: v })}
                  />
                  <Go
                    busy={act.busy}
                    disabled={whole(pri[str(r.id)] ?? "") === null}
                    onClick={() =>
                      void act.run(
                        PERF.queueSet,
                        "POST",
                        { jobId: str(r.id), priority: whole(pri[str(r.id)] ?? "") },
                        "Priority changed.",
                      )
                    }
                  >
                    Set
                  </Go>
                </span>
              )}
            />
            {act.msg && (
              <p role="status" className="text-sm text-forest">
                {act.msg}
              </p>
            )}
            {act.err && (
              <p role="alert" className="text-sm text-red-700">
                {act.err}
              </p>
            )}
          </>
        )}
      </Loaded>
    </Section>
  );
}

/* ---------- scaling ---------- */

export function ScalingPanel() {
  const runs = useGet<unknown>(PERF.scalingRuns);
  const chk = useResult<unknown>();
  const [pts, setPts] = useState<Record<string, string>[]>([
    { instances: "1", rps: "", p95: "" },
    { instances: "2", rps: "", p95: "" },
    { instances: "4", rps: "", p95: "" },
  ]);
  const val = useResult<unknown>();
  const [min, setMin] = useState("2");
  const [max, setMax] = useState("8");
  const [cpu, setCpu] = useState("65");
  const [up, setUp] = useState("60");
  const [down, setDown] = useState("300");
  const as = useResult<unknown>();
  const [lag, setLag] = useState("");
  const rep = useResult<unknown>();
  const points = pts
    .filter((x) => x.instances && x.rps && x.p95)
    .map((x) => ({
      instances: whole(x.instances) ?? 0,
      rps: real(x.rps) ?? 0,
      p95: real(x.p95) ?? 0,
    }));
  const mn = whole(min),
    mx = whole(max),
    c = real(cpu);
  const asBad =
    mn === null || mx === null || mn < 1 || mx < mn
      ? "Maximum must be at least the minimum, and the minimum at least 1."
      : c === null || c < 10 || c > 95
        ? "Target CPU is 10 to 95 percent."
        : "";
  const out = rec(as.data);
  return (
    <div className="space-y-4">
      <Section
        title="Is the code safe to run on several servers?"
        note="Looks for things that break when two copies run side by side: files kept on disk, memory-only sessions, local timers."
        action={
          <Go busy={chk.busy} onClick={() => void chk.run(PERF.scalingCheck, "POST")}>
            Run the check
          </Go>
        }
      >
        {chk.err && (
          <p role="alert" className="text-sm text-red-700">
            {chk.err}
          </p>
        )}
        {chk.data !== null && (
          <Outcome
            d={rec(chk.data)}
            good="Safe to run on several servers"
            bad="Not yet safe to run on several servers"
          />
        )}
        <Loaded q={runs}>
          {() => (
            <AutoTable
              caption="Earlier checks"
              rows={asArr<Rec>(runs.data).map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "ok", "problems"]}
              empty="No earlier checks."
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Does adding servers help?"
        note="Enter what you measured with 1, 2, 4… servers. Good scaling roughly doubles requests per second when servers double."
        submit="Check the scaling"
        busy={val.busy}
        err={val.err}
        disabled={points.length < 2}
        onSubmit={() => void val.run(PERF.scalingValidate, "POST", { points })}
      >
        <RowGrid
          label="Measurements"
          columns={[
            { key: "instances", head: "Servers", type: "number" },
            { key: "rps", head: "Requests/second", type: "number" },
            { key: "p95", head: "95th percentile (ms)", type: "number" },
          ]}
          rows={pts}
          onChange={setPts}
          blank={{ instances: "", rps: "", p95: "" }}
          max={12}
          addLabel="Add a measurement"
        />
        {val.data !== null && (
          <Outcome d={rec(val.data)} good="Scaling works" bad="Scaling is weaker than expected" />
        )}
      </FormCard>
      <FormCard
        title="Write an autoscaling rule"
        note="Makes the settings that add servers when busy and remove them when quiet."
        submit="Generate"
        busy={as.busy}
        err={as.err}
        disabled={!!asBad}
        onSubmit={() =>
          void as.run(PERF.autoscaling, "POST", {
            min: mn,
            max: mx,
            targetCpuPct: c,
            scaleUpCooldownSec: whole(up) ?? 60,
            scaleDownCooldownSec: whole(down) ?? 300,
          })
        }
      >
        <div className="flex flex-wrap gap-3">
          <NumBox label="Fewest servers" value={min} onChange={setMin} min={1} />
          <NumBox label="Most servers" value={max} onChange={setMax} min={1} />
          <NumBox
            label="Add more above"
            value={cpu}
            onChange={setCpu}
            min={10}
            max={95}
            suffix="% CPU"
          />
          <NumBox label="Wait before adding" value={up} onChange={setUp} min={0} suffix="s" />
          <NumBox label="Wait before removing" value={down} onChange={setDown} min={0} suffix="s" />
        </div>
        {asBad && <p className="text-xs text-red-700">{asBad}</p>}
        {as.data !== null && (
          <>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-xs">
              {str(out.config ?? out.yaml ?? out.manifest) || JSON.stringify(as.data, null, 2)}
            </pre>
            <Go
              quiet
              onClick={() =>
                saveText(
                  "autoscaling.yaml",
                  str(out.config ?? out.yaml ?? out.manifest) || JSON.stringify(as.data, null, 2),
                  "text/yaml",
                )
              }
            >
              Save to this device
            </Go>
          </>
        )}
      </FormCard>
      <FormCard
        title="Is the database copy keeping up?"
        note="Enter how many seconds the read copy is behind the main database. Leave empty if there is no copy."
        submit="Check replication"
        busy={rep.busy}
        err={rep.err}
        onSubmit={() =>
          void rep.run(PERF.replication, "POST", {
            lagSeconds: lag.trim() === "" ? null : real(lag),
          })
        }
      >
        <NumBox label="Seconds behind" value={lag} onChange={setLag} min={0} suffix="s" />
        {rep.data !== null && (
          <Outcome
            d={rec(rep.data)}
            good="Replication is healthy"
            bad="Replication needs attention"
          />
        )}
      </FormCard>
    </div>
  );
}

/* ---------- balancer and CDN ---------- */

export function BalancerPanel() {
  const [servers, setServers] = useState<string[]>(["10.0.0.11:4000", "10.0.0.12:4000"]);
  const [method, setMethod] = useState<"round_robin" | "least_conn" | "ip_hash">("least_conn");
  const [name, setName] = useState("");
  const [health, setHealth] = useState("/health");
  const [keep, setKeep] = useState("32");
  const [fails, setFails] = useState("3");
  const gen = useResult<unknown>();
  const runs = useGet<unknown>(PERF.balancerRuns, [gen.at]);
  const [counts, setCounts] = useState<Record<string, string>[]>([
    { server: "", n: "" },
    { server: "", n: "" },
  ]);
  const ver = useResult<unknown>();
  const list = servers.map((s) => s.trim()).filter(Boolean);
  const map = Object.fromEntries(
    counts
      .filter((x) => x.server.trim() && x.n !== "")
      .map((x) => [x.server.trim(), real(x.n) ?? 0]),
  );
  const out = rec(gen.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Write a load balancer setup"
        note="Makes the nginx settings that share traffic across your servers and skip any that stop answering."
        submit="Generate"
        busy={gen.busy}
        err={gen.err}
        disabled={list.length < 2}
        onSubmit={() =>
          void gen.run(PERF.balancerGenerate, "POST", {
            servers: list,
            method,
            ...(name.trim() ? { serverName: name.trim() } : {}),
            healthPath: health.trim() || "/health",
            keepalive: whole(keep) ?? 32,
            maxFails: whole(fails) ?? 3,
          })
        }
      >
        <LineList
          label="Servers"
          items={servers}
          onChange={setServers}
          max={20}
          addLabel="Add a server"
          placeholder="address:port"
        />
        <Segmented
          name="How to share"
          value={method}
          onChange={setMethod}
          options={[
            { id: "round_robin", label: "Take turns" },
            { id: "least_conn", label: "Least busy first" },
            { id: "ip_hash", label: "Same visitor, same server" },
          ]}
        />
        <div className="flex flex-wrap gap-3">
          <Field label="Site name (optional)" value={name} onChange={setName} max={120} />
          <Field label="Health check path" value={health} onChange={setHealth} max={120} />
          <NumBox label="Kept-open connections" value={keep} onChange={setKeep} min={0} />
          <NumBox label="Failures before skipping" value={fails} onChange={setFails} min={1} />
        </div>
        {gen.data !== null && (
          <>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-xs">
              {str(out.config ?? out.nginx) || JSON.stringify(gen.data, null, 2)}
            </pre>
            <Go
              quiet
              onClick={() =>
                saveText(
                  "load-balancer.conf",
                  str(out.config ?? out.nginx) || JSON.stringify(gen.data, null, 2),
                  "text/plain",
                )
              }
            >
              Save to this device
            </Go>
          </>
        )}
      </FormCard>
      <FormCard
        title="Is traffic shared fairly?"
        note="After a test, enter how many requests each server handled."
        submit="Check the spread"
        busy={ver.busy}
        err={ver.err}
        disabled={Object.keys(map).length < 2}
        onSubmit={() => void ver.run(PERF.balancerVerify, "POST", { counts: map })}
      >
        <RowGrid
          label="Requests handled"
          columns={[
            { key: "server", head: "Server" },
            { key: "n", head: "Requests", type: "number" },
          ]}
          rows={counts}
          onChange={setCounts}
          blank={{ server: "", n: "" }}
          max={20}
          addLabel="Add a server"
        />
        {ver.data !== null && (
          <Outcome
            d={rec(ver.data)}
            good="Traffic is shared evenly enough"
            bad="Traffic is lopsided"
          />
        )}
      </FormCard>
      <Section title="Earlier balancer runs">
        <Loaded q={runs}>
          {() => (
            <AutoTable
              caption="Balancer runs"
              rows={asArr<Rec>(runs.data).map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "kind", "ok", "servers"]}
              empty="No runs yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function CdnPanel() {
  const plan = useGet<unknown>(PERF.cdnPlan);
  const chk = useResult<unknown>();
  const resp = useResult<unknown>();
  const [url, setUrl] = useState("");
  const [hdr, setHdr] = useState<Record<string, string>[]>([
    { name: "cache-control", value: "" },
    { name: "content-type", value: "" },
    { name: "etag", value: "" },
  ]);
  const headers = Object.fromEntries(
    hdr
      .filter((h) => h.name.trim() && h.value.trim())
      .map((h) => [h.name.trim().toLowerCase(), h.value.trim()]),
  );
  return (
    <div className="space-y-4">
      <Section title="CDN plan" note="How static files should be cached close to learners.">
        <Loaded q={plan}>{(d) => <ResultView data={d} caption="Plan" />}</Loaded>
      </Section>
      <Section
        title="Is the site ready for a CDN?"
        note="Checks that files have fingerprints in their names and the right caching rules."
        action={
          <Go busy={chk.busy} onClick={() => void chk.run(PERF.cdnCheck, "POST")}>
            Run the check
          </Go>
        }
      >
        {chk.err && (
          <p role="alert" className="text-sm text-red-700">
            {chk.err}
          </p>
        )}
        {chk.data !== null && (
          <Outcome d={rec(chk.data)} good="Ready for a CDN" bad="Not ready for a CDN yet" />
        )}
      </Section>
      <FormCard
        title="Check one real response"
        note="Open a file in your browser's network tab and copy its address and headers here."
        submit="Check the response"
        busy={resp.busy}
        err={resp.err}
        disabled={!/^https?:\/\/\S+$/.test(url.trim()) || !Object.keys(headers).length}
        onSubmit={() => void resp.run(PERF.cdnResponse, "POST", { url: url.trim(), headers })}
      >
        <Field label="Address of the file" value={url} onChange={setUrl} max={400} />
        <RowGrid
          label="Response headers"
          columns={[
            { key: "name", head: "Header" },
            { key: "value", head: "Value" },
          ]}
          rows={hdr}
          onChange={setHdr}
          blank={{ name: "", value: "" }}
          max={30}
          addLabel="Add a header"
        />
        {resp.data !== null && (
          <Outcome
            d={rec(resp.data)}
            good="This response is cache-friendly"
            bad="This response will not cache well"
          />
        )}
      </FormCard>
    </div>
  );
}

export function SessionsPanel() {
  const runs = useGet<unknown>(PERF.sessionRuns);
  const r = useResult<unknown>();
  return (
    <Section
      title="Do sessions survive more than one server?"
      note="Checks that a person who signs in on one server stays signed in when the next request lands on another."
      action={
        <Go
          busy={r.busy}
          onClick={async () => {
            await r.run(PERF.sessionAudit, "POST");
            runs.reload();
          }}
        >
          Run the audit
        </Go>
      }
    >
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <Outcome
          d={rec(r.data)}
          good="Sessions are shared safely"
          bad="Sessions would break on several servers"
        />
      )}
      <Loaded q={runs}>
        {() => (
          <AutoTable
            caption="Earlier audits"
            rows={asArr<Rec>(runs.data).map((x) => ({ ...x, when: when(str(x.createdAt)) }))}
            only={["when", "ok", "problems"]}
            empty="No audits yet."
          />
        )}
      </Loaded>
    </Section>
  );
}
