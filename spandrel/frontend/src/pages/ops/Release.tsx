import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDateTime, fmtNum, fmtRel, saveBlob, saveText, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Details,
  Empty,
  KV,
  Modal,
  NumberInput,
  PageHead,
  Progress,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Findings, num, pct, Verdict } from "../control/common";

/* ═════════════ Recovery ═════════════ */
function Drill({ id, scenario, steps, onClose }: { id: string; scenario: string; steps: any[]; onClose: () => void }) {
  const toast = useToast();
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [outcome, setOutcome] = useState("passed");
  const [loss, setLoss] = useState<number | undefined>();
  const [notes, setNotes] = useState("");
  const tick = useAction(async (n: number) => { await api.post(`/ops/dr/drills/${id}/steps/${n}`, {}); setDone((d) => ({ ...d, [n]: true })); }, { onError: toast.fail });
  const finish = useAction(async () => { await api.post(`/ops/dr/drills/${id}/finish`, { outcome, data_loss_hours: loss, notes }); toast.ok("Drill recorded"); onClose(); }, { onError: toast.fail });
  return (
    <Modal title={`Drill: ${titleCase(scenario)}`} sub="Work through each step as if it were real, ticking them off as you do." size="wide" onClose={onClose}>
      <div className="col gap-lg">
        <div className="col gap-sm">
          {steps.map((s) => (
            <div key={s.n} className="row top gap" style={{ opacity: done[s.n] ? 0.6 : 1 }}>
              <span className="step-no">{s.n}</span>
              <div style={{ flex: 1 }}><b>{titleCase(s.role)}</b><div className="soft small">{s.action}</div></div>
              <Button size="xs" disabled={done[s.n]} onClick={() => tick.run(s.n)}>{done[s.n] ? "Done" : "Mark done"}</Button>
            </div>
          ))}
        </div>
        <Card title="How did it go?">
          <div className="col gap">
            <Segmented value={outcome} onChange={setOutcome} options={[{ value: "passed", label: "Passed" }, { value: "failed", label: "Failed" }, { value: "abandoned", label: "Abandoned" }]} />
            <NumberInput label="Hours of data that would have been lost" value={loss} onChange={setLoss} min={0} step="0.5" />
            <TextArea label="What did you learn?" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <div><Button variant="primary" loading={finish.busy} onClick={() => finish.run()}>Record the result</Button></div>
          </div>
        </Card>
      </div>
    </Modal>
  );
}

function Recovery() {
  const read = useAsync(() => api.get("/ops/dr/readiness"), []);
  const sc = useAsync(() => api.get("/ops/dr/scenarios"), []);
  const drills = useAsync(() => api.get("/ops/dr/drills"), []);
  const staging = useAsync(() => api.get("/ops/recovery/staging"), []);
  const backups = useAsync(() => api.get("/adm/backups"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [look, setLook] = useState<string | null>(null);
  const proc = useAsync(() => api.get(`/ops/dr/scenarios/${look}`), [look], !!look);
  const [active, setActive] = useState<any>(null);
  const [pick, setPick] = useState("");
  const admin = can("ops.admin");
  const start = useAction(async (k: string) => { const d = await api.post("/ops/dr/drills", { scenario: k }); setActive({ ...d }); drills.reload(); }, { onError: toast.fail });
  const stage = useAction(async () => { const r = await api.post("/ops/recovery/stage", { backup_id: pick }); toast.ok(r.message || "Restored to a scratch copy. Live data was not touched."); staging.reload(); }, { onError: toast.fail });
  const clear = useAction(async () => { const ok = await confirm({ title: "Delete scratch restores older than a day", confirm: "Delete", danger: true }); if (!ok) return; await api.post("/ops/recovery/staging/clear", { older_than_hours: 24 }); staging.reload(); }, { onError: toast.fail });
  const plan = useAction(async () => { const f = await api.blob("GET", "/ops/dr/plan"); saveBlob(f.blob, f.filename.replace(/^silas-/, "spandrel-")); }, { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <AsyncView state={read}>
        {(d) => (
          <>
            <div className="grid g3">
              <Stat label="Recovery readiness" value={`${fmtNum(d.score, 0)}%`} detail={d.verdict ? titleCase(d.verdict) : undefined} kind={d.score >= 80 ? "ok" : d.score >= 50 ? "warn" : "bad"} />
              <Stat label="Checks passing" value={`${d.checks.filter((c: any) => c.ok).length}/${d.checks.length}`} />
              <Stat label="Gaps" value={d.gaps.length} kind={d.gaps.length ? "warn" : "ok"} />
            </div>
            <Findings items={d.gaps.map((g: string) => ({ severity: "warning", title: g }))} empty="No gaps in the recovery plan." />
          </>
        )}
      </AsyncView>
      <Card title="If something goes wrong" sub="Choose what has happened to see who does what, in order" actions={<Button size="xs" onClick={() => plan.run()}>Download the full plan</Button>}>
        <AsyncView state={sc}>
          {(d) => (
            <Table
              compact
              rows={d.scenarios}
              rowKey={(r: any) => r.key}
              onRow={(r: any) => setLook(r.key)}
              cols={[
                { key: "t", head: "Scenario", render: (r: any) => <b>{r.title}</b> },
                { key: "o", head: "Back within", num: true, render: (r: any) => `${r.rto_hours} h` },
                { key: "p", head: "Lose at most", num: true, render: (r: any) => `${r.rpo_hours} h of work` },
                { key: "l", head: "Last rehearsed", render: (r: any) => (r.last_drill ? fmtRel(r.last_drill) : <Badge kind="warn">never</Badge>) },
                { key: "a", head: "", render: (r: any) => admin && <Button size="xs" onClick={(e: any) => { e.stopPropagation(); start.run(r.key); }}>Rehearse</Button> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card title="Rehearsals so far">
        <AsyncView state={drills}>
          {(d) => d.drills.length ? <Table compact rows={d.drills} rowKey={(r: any) => r.id} cols={[{ key: "s", head: "Scenario", render: (r: any) => titleCase(r.scenario) }, { key: "t", head: "Started", render: (r: any) => fmtDateTime(r.started_at) }, { key: "o", head: "Outcome", render: (r: any) => <StatusBadge status={r.outcome} /> }, { key: "l", head: "Data that would be lost", render: (r: any) => (r.data_loss_hours != null ? `${r.data_loss_hours} h` : "—") }, { key: "n", head: "", render: (r: any) => <span className="muted small">{r.notes}</span> }]} /> : <Empty title="No rehearsal has been done" >Do one for the most likely scenario this term.</Empty>}
        </AsyncView>
      </Card>
      {admin && (
        <Card title="Try a restore without touching live data" sub="Restores a backup into a scratch folder so you can check it opens and looks right">
          <div className="row gap-sm wrap">
            <div style={{ minWidth: 320 }}>
              <AsyncView state={backups}>{(d) => <Select value={pick} onChange={setPick} placeholder="Choose a backup" options={d.backups.map((b: any) => ({ value: b.id, label: `${titleCase(b.kind)} · ${fmtDateTime(b.created_at)}` }))} />}</AsyncView>
            </div>
            <Button variant="primary" loading={stage.busy} disabled={!pick} onClick={() => stage.run()}>Restore to scratch</Button>
          </div>
          <AsyncView state={staging}>
            {(d) => d.files.length > 0 && (
              <div className="mt">
                <Table compact rows={d.files} rowKey={(r: any) => r.name || r.path} cols={[{ key: "n", head: "Scratch copy", render: (r: any) => <code>{r.name || r.path}</code> }, { key: "s", head: "Size", num: true, render: (r: any) => fmtBytes(r.size) }, { key: "a", head: "Made", render: (r: any) => fmtRel(r.modified ?? r.created_at) }]} />
                <div className="mt-sm"><Button size="xs" variant="ghost" onClick={() => clear.run()}>Delete old scratch copies</Button></div>
              </div>
            )}
          </AsyncView>
        </Card>
      )}
      {look && (
        <Modal title="Procedure" size="wide" onClose={() => setLook(null)}>
          <AsyncView state={proc}>
            {(p) => (
              <div className="col gap-lg">
                <div><b>{p.title}</b><div className="muted small">Aim: back within {p.rto_hours} h, losing at most {p.rpo_hours} h of work. You will notice it when: {p.detect}</div></div>
                {p.roles_without_a_named_contact.length > 0 && <Alert kind="warn" title="Nobody is named for some roles">{p.roles_without_a_named_contact.map(titleCase).join(", ")}</Alert>}
                {p.steps.map((s: any) => <div key={s.n} className="row top gap"><span className="step-no">{s.n}</span><div><b>{titleCase(s.role)}</b>{s.person && <span className="muted"> · {s.person}</span>}<div className="soft small">{s.action}</div></div></div>)}
                <div className="small"><b>Then check</b><ul>{p.verify.map((v: string) => <li key={v}>{v}</li>)}</ul></div>
              </div>
            )}
          </AsyncView>
        </Modal>
      )}
      {active && <Drill id={active.id} scenario={active.scenario} steps={active.steps} onClose={() => { setActive(null); drills.reload(); }} />}
    </div>
  );
}

/* ═════════════ Deployment ═════════════ */
function LintResult({ r }: { r: any }) {
  return (
    <div className="col gap-sm mt">
      <Alert kind={r.verdict === "pass" ? "ok" : r.verdict === "warn" ? "warn" : "bad"} title={r.verdict === "pass" ? "No problems found" : `${r.counts.high} serious, ${r.counts.medium} to look at, ${r.counts.low} minor`} />
      <Findings items={r.findings.map((f: any) => ({ severity: f.severity, title: f.rule, body: f.detail, action: f.line ? `Line ${f.line}` : undefined }))} empty="" />
    </div>
  );
}

function Deployment() {
  const live = useAsync(() => api.get("/ops/deployment/live"), []);
  const prof = useAsync(() => api.get("/ops/deployment/profiles"), []);
  const toast = useToast();
  const [kind, setKind] = useState("environment");
  const [text, setText] = useState("");
  const [profile, setProfile] = useState("production");
  const [res, setRes] = useState<any>(null);
  const check = useAction(
    async () => {
      if (kind === "dockerfile") setRes(await api.post("/ops/deployment/dockerfile", { text: text || undefined }));
      else if (kind === "compose") setRes(await api.post("/ops/deployment/compose", { text: text || undefined }));
      else if (kind === "template") setRes(await api.post("/ops/deployment/env-template", { text: text || undefined, profile }));
      else {
        const env: Record<string, string> = {};
        text.split("\n").forEach((l) => { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ""); });
        setRes(await api.post("/ops/deployment/environment", { env: text.trim() ? env : undefined, profile }));
      }
    },
    { onError: toast.fail },
  );
  const guide = useAction(async () => saveText(await api.text("GET", "/ops/deployment/guide"), "spandrel-deployment-guide.md", "text/markdown"), { onError: toast.fail });
  const hints: Record<string, string> = {
    environment: "Paste NAME=value lines from your .env file. Leave empty to check this running installation.",
    dockerfile: "Paste a Dockerfile. Leave empty to check the one shipped with Spandrel.",
    compose: "Paste a docker-compose file. Leave empty to check the one shipped with Spandrel.",
    template: "Paste an .env template you intend to hand out. Spandrel checks that it contains no real secrets.",
  };
  return (
    <div className="col gap-lg">
      <AsyncView state={live}>
        {(d) => (
          <Card title="This installation" sub="Secret values are never shown, only whether they are set">
            <Alert kind={d.ready_for_production ? "ok" : "warn"} title={d.ready_for_production ? "Ready for production" : `Running as ${d.environment}; would not start in production`}>
              {d.would_block_production_start.length > 0 && <ul className="small">{d.would_block_production_start.map((g: string) => <li key={g}>{g}</li>)}</ul>}
            </Alert>
            <Details summary="Show settings"><KV items={Object.entries<any>(d.settings).map(([k, v]) => [<code key={k}>{k}</code>, String(v)])} /></Details>
          </Card>
        )}
      </AsyncView>
      <AsyncView state={prof}>
        {(p) => (
          <div className="grid g2">
            {(["production", "development"] as const).map((k) => (
              <Card key={k} title={k === "production" ? "Before going live" : "For a development machine"}>
                <div className="col gap-sm">
                  {p[k].map((e: any) => <div key={e.expectation} className="row top gap small"><StatusBadge status={e.met ? "pass" : "fail"} label={e.met ? "Met" : "Not met"} /><span>{e.expectation}</span></div>)}
                </div>
              </Card>
            ))}
          </div>
        )}
      </AsyncView>
      <Card title="Check a file before you deploy it" actions={<Button size="xs" onClick={() => guide.run()}>Download the deployment guide</Button>}>
        <div className="col gap">
          <Segmented value={kind} onChange={(v) => { setKind(v); setRes(null); }} options={[{ value: "environment", label: "Environment" }, { value: "dockerfile", label: "Dockerfile" }, { value: "compose", label: "Compose file" }, { value: "template", label: "Env template" }]} />
          {(kind === "environment" || kind === "template") && <Segmented value={profile} onChange={setProfile} options={[{ value: "production", label: "For production" }, { value: "development", label: "For development" }]} />}
          <TextArea mono tall value={text} onChange={(e) => setText(e.target.value)} placeholder={hints[kind]} hint={hints[kind]} />
          <div><Button variant="primary" loading={check.busy} onClick={() => check.run()}>Check</Button></div>
          {res && <LintResult r={res} />}
        </div>
      </Card>
    </div>
  );
}

/* ═════════════ Load testing ═════════════ */
function LoadTests() {
  const sc = useAsync(() => api.get("/ops/loadtests/scenarios"), []);
  const hist = useAsync(() => api.get("/ops/loadtests"), []);
  const { can } = useSession();
  const toast = useToast();
  const [scenario, setScenario] = useState("smoke");
  const [users, setUsers] = useState<number | undefined>(10);
  const [dur, setDur] = useState<number | undefined>(15);
  const [p95, setP95] = useState<number | undefined>(1500);
  const [err, setErr] = useState<number | undefined>(1);
  const [target, setTarget] = useState("inprocess");
  const [sure, setSure] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const one = useAsync(() => api.get(`/ops/loadtests/${open}`), [open], !!open);
  const external = target !== "inprocess";
  const run = useAction(
    async () => {
      const r = await api.post("/ops/loadtests", { scenario, users, duration_s: dur, p95_ms: p95, max_error_rate: (err ?? 1) / 100, target, confirm: sure });
      toast.ok(r.passed === false ? "The test finished and missed its targets" : "The test finished");
      hist.reload();
      setOpen(r.id);
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Alert kind="warn" title="A load test puts real strain on the system">Run it out of hours, and never against a server people are using unless you tick the box below.</Alert>
      <Card title="Run a test">
        <AsyncView state={sc}>
          {(d) => (
            <div className="col gap">
              <Select label="What the pretend users do" value={scenario} onChange={setScenario} options={d.scenarios.map((s: any) => ({ value: s.name, label: `${titleCase(s.name)}: ${s.description}` }))} />
              <div className="grid g4">
                <NumberInput label="Pretend users at once" value={users} onChange={setUsers} min={1} />
                <NumberInput label="For how long (seconds)" value={dur} onChange={setDur} min={1} />
                <NumberInput label="Slow end must stay under (ms)" value={p95} onChange={setP95} min={1} />
                <NumberInput label="Failures allowed (%)" value={err} onChange={setErr} min={0} max={100} step="0.1" />
              </div>
              <TextInput label="Where to aim it" value={target} onChange={(e) => setTarget(e.target.value)} hint="“inprocess” tests a private copy inside Spandrel and is always safe. A web address tests a real server." />
              {external && <Check checked={sure} onChange={setSure}>I understand this will load a live server</Check>}
              <div><Button variant="primary" loading={run.busy} disabled={!can("ops.admin") || (external && !sure)} onClick={() => run.run()}>Start the test</Button></div>
            </div>
          )}
        </AsyncView>
      </Card>
      <Card title="Earlier tests">
        <AsyncView state={hist}>
          {(d) => d.tests.length ? <Table compact rows={d.tests} rowKey={(r: any) => r.id} onRow={(r: any) => setOpen(r.id)} cols={[{ key: "t", head: "When", render: (r: any) => fmtRel(r.started_at ?? r.created_at) }, { key: "s", head: "Scenario", render: (r: any) => titleCase(r.scenario) }, { key: "u", head: "Users", num: true, render: (r: any) => r.users }, { key: "r", head: "Result", render: (r: any) => <StatusBadge status={r.passed ? "pass" : "fail"} label={r.passed ? "Met targets" : "Missed targets"} /> }]} /> : <Empty title="No test has been run" />}
        </AsyncView>
      </Card>
      {open && (
        <Modal title="Test result" size="wide" onClose={() => setOpen(null)}>
          <AsyncView state={one}>
            {(t) => (
              <div className="col gap-lg">
                <Alert kind={t.passed ? "ok" : "bad"} title={t.passed ? "It held up" : "It did not meet the targets"}>{t.reasons?.join?.(" · ") || t.summary}</Alert>
                <KV items={Object.entries<any>(t.metrics || t.results || t).filter(([, v]) => typeof v === "number" || typeof v === "string").slice(0, 16).map(([k, v]) => [titleCase(k), typeof v === "number" ? fmtNum(v, 2) : v])} />
              </div>
            )}
          </AsyncView>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Go-live check ═════════════ */
function GoLive() {
  const hist = useAsync(() => api.get("/ops/readiness/history"), []);
  const [r, setR] = useState<any>(null);
  const [area, setArea] = useState("");
  const toast = useToast();
  const run = useAction(async () => { setR(await api.post("/ops/readiness", {})); hist.reload(); }, { onError: toast.fail });
  const dl = useAction(async (id: string) => { const f = await api.blob("GET", `/ops/readiness/${id}/download`); saveBlob(f.blob, f.filename.replace(/^silas-/, "spandrel-")); }, { onError: toast.fail });
  const checks: any[] = (r?.checks || []).filter((c: any) => !area || c.area === area);
  return (
    <div className="col gap-lg">
      <Card title="Is Spandrel ready to go live?" sub="Fifty checks across configuration, security, data safety, monitoring and more. Each failing check says what to do.">
        <Button variant="primary" loading={run.busy} onClick={() => run.run()}>Run the checks</Button>
      </Card>
      {r && (
        <>
          <div className="grid g3">
            <Stat label="Overall" value={`${fmtNum(r.score, 0)}%`} detail={titleCase(r.verdict || "")} kind={r.blockers.length ? "bad" : r.score >= 90 ? "ok" : "warn"} />
            <Stat label="Blocks going live" value={r.blockers.length} kind={r.blockers.length ? "bad" : "ok"} />
            <Stat label="Could not be checked here" value={r.unknown_blockers?.length || 0} kind={r.unknown_blockers?.length ? "warn" : "ok"} />
          </div>
          {r.blockers.length > 0 && <Card title="These must be fixed first"><Findings items={r.blockers.map((b: any) => ({ severity: "critical", title: titleCase(String(b.check).replace(/[._]/g, " ")), body: b.evidence }))} /></Card>}
          <Card title="Next actions"><ol className="small">{r.next_actions.map((a: any) => <li key={a.check} className="mb"><b>{titleCase(String(a.check).replace(/[._]/g, " "))}</b>: {a.do}</li>)}</ol></Card>
          <Card title="By area">
            <div className="grid g3">
              {Object.entries<any>(r.areas).map(([k, a]) => (
                <button key={k} className="tile" style={{ textAlign: "left", cursor: "pointer", borderColor: area === k ? "var(--blue-400)" : undefined }} onClick={() => setArea(area === k ? "" : k)}>
                  <div style={{ flex: 1 }}>
                    <div className="row between"><b>{a.title}</b><span>{fmtNum(a.score, 0)}%</span></div>
                    <Progress value={a.score} kind={a.score >= 90 ? "ok" : a.score >= 60 ? "warn" : "bad"} />
                    <div className="muted small mt-sm">{a.pass} pass · {a.warn} warn · {a.fail} fail{a.unknown ? ` · ${a.unknown} unknown` : ""}</div>
                  </div>
                </button>
              ))}
            </div>
          </Card>
          <Card title={area ? `Checks: ${titleCase(area)}` : "Every check"}>
            <Table
              compact
              rows={checks}
              rowKey={(c: any) => c.id}
              cols={[
                { key: "s", head: "", render: (c: any) => <StatusBadge status={c.status} /> },
                { key: "n", head: "Check", render: (c: any) => <div><b>{c.name || c.id}</b>{c.blocker && <> <Badge kind="bad">blocks going live</Badge></>}<div className="muted small">{c.evidence}</div></div> },
                { key: "r", head: "What to do", render: (c: any) => <span className="small soft">{c.status === "pass" ? "" : c.remediation}</span> },
              ]}
            />
          </Card>
        </>
      )}
      <Card title="Earlier assessments">
        <AsyncView state={hist}>
          {(d) => d.assessments.length ? <Table compact rows={d.assessments} rowKey={(a: any) => a.id} cols={[{ key: "t", head: "When", render: (a: any) => fmtDateTime(a.created_at) }, { key: "s", head: "Score", num: true, render: (a: any) => `${fmtNum(a.score, 0)}%` }, { key: "b", head: "Blockers", num: true, render: (a: any) => a.blockers ?? a.blocker_count ?? "" }, { key: "d", head: "", render: (a: any) => <Button size="xs" variant="ghost" onClick={() => dl.run(a.id)}>Download</Button> }]} /> : <Empty title="No assessment yet" />}
        </AsyncView>
      </Card>
    </div>
  );
}

export default function Release() {
  useTitle("Recovery and release");
  const [tab, setTab] = useState("recovery");
  return (
    <div className="page">
      <PageHead eyebrow="Operations" title="Recovery and release" lead="Practise recovering from disasters, check what you are about to deploy, test how much load it can take, and decide whether it is ready to go live." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "recovery", label: "Disaster recovery" }, { id: "deploy", label: "Deployment" }, { id: "load", label: "Load testing" }, { id: "golive", label: "Go-live check" }]} />
      <div className="mt">
        {tab === "recovery" && <Recovery />}
        {tab === "deploy" && <Deployment />}
        {tab === "load" && <LoadTests />}
        {tab === "golive" && <GoLive />}
      </div>
    </div>
  );
}
