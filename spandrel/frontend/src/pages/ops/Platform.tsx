import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtDuration, fmtNum, fmtRel, saveText, titleCase } from "../../lib/format";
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
  Modal,
  NumberInput,
  PageHead,
  Progress,
  Segmented,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Findings, num, Verdict } from "../control/common";

/* ═════════════ Scaling ═════════════ */
function Scaling() {
  const n = useAsync(() => api.get("/ops/scaling/nodes"), []);
  const st = useAsync(() => api.get("/ops/scaling/state"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [rps, setRps] = useState<number | undefined>(20);
  const [per, setPer] = useState<number | undefined>();
  const [head, setHead] = useState<number | undefined>(30);
  const [dbc, setDbc] = useState<number | undefined>(100);
  const [plan, setPlan] = useState<any>(null);
  const [needsMeasure, setNeedsMeasure] = useState<string | null>(null);
  const admin = can("ops.admin");
  const calc = useAction(
    async () => {
      setNeedsMeasure(null);
      try {
        setPlan(await api.post("/ops/scaling/capacity", { target_rps: rps, per_node_rps: per, headroom: (head ?? 30) / 100, db_max_connections: dbc }));
      } catch (e: any) {
        if (e?.code === "conflict" || /per-node/.test(e?.message || "")) { setNeedsMeasure(e.message); setPlan(null); } else throw e;
      }
    },
    { onError: toast.fail },
  );
  const drain = useAction(
    async (on: boolean) => {
      const ok = await confirm({ title: on ? "Stop this server taking new work" : "Let this server take work again", body: on ? "Use this before restarting it. Requests already running finish; new ones go to other servers." : undefined, confirm: on ? "Drain" : "Resume" });
      if (!ok) return;
      await api.post("/ops/scaling/drain", { on });
      toast.ok(on ? "Draining" : "Taking work again");
      n.reload();
    },
    { onError: toast.fail },
  );
  const forget = useAction(
    async (id: string) => {
      const ok = await confirm({ title: "Forget this server", body: "It disappears from this list. It will reappear if it is still running.", confirm: "Forget", danger: true });
      if (!ok) return;
      await api.del(`/ops/scaling/nodes/${id}`);
      n.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={n}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Servers alive" value={d.alive} detail={d.dead ? `${d.dead} stopped reporting` : "All reporting"} kind={d.dead ? "warn" : "ok"} />
              <Stat label="Coordinator" value={d.leader?.live ? "Elected" : "None"} detail={d.leader?.holder} kind={d.leader?.live ? "ok" : "bad"} />
              <Stat label="Versions running" value={d.versions_running.join(", ")} kind={d.mixed_versions ? "warn" : ""} detail={d.mixed_versions ? "Mixed versions: finish the roll-out" : undefined} />
            </div>
            <Card title="Servers">
              <Table
                compact
                rows={d.nodes}
                rowKey={(r: any) => r.node_id}
                cols={[
                  { key: "n", head: "Server", render: (r: any) => <div><b>{r.host}</b> {r.this_node && <Badge kind="mute">this one</Badge>} {r.is_leader && <Badge kind="ok">coordinator</Badge>}<div className="muted small">{r.node_id}</div></div> },
                  { key: "s", head: "State", render: (r: any) => (r.draining ? <Badge kind="warn">draining</Badge> : <StatusBadge status={r.alive ? "alive" : "dead"} />) },
                  { key: "h", head: "Last heard", render: (r: any) => `${fmtNum(r.heartbeat_age_s, 0)} s ago` },
                  { key: "u", head: "Up for", render: (r: any) => fmtDuration(r.uptime_s) },
                  { key: "v", head: "Release", render: (r: any) => r.version },
                  { key: "a", head: "", render: (r: any) => admin && (r.this_node ? <Button size="xs" onClick={() => drain.run(!r.draining)}>{r.draining ? "Resume" : "Drain"}</Button> : !r.alive ? <Button size="xs" variant="ghost" onClick={() => forget.run(r.node_id)}>Forget</Button> : null) },
                ]}
              />
            </Card>
          </>
        )}
      </AsyncView>
      <Card title="Is it safe to run more than one server?" sub="Some parts keep state in memory or on one disk. Those must be moved first.">
        <AsyncView state={st}>
          {(s) => (
            <div className="col gap">
              <Alert kind={s.safe_to_scale_out ? "ok" : "warn"} title={s.safe_to_scale_out ? "Safe to add servers" : "Not yet safe to add servers"}>
                {s.blockers.join(" · ")}
              </Alert>
              <Table
                compact
                rows={s.components}
                rowKey={(r: any) => r.component}
                cols={[
                  { key: "c", head: "Part", render: (r: any) => <b>{titleCase(r.component)}</b> },
                  { key: "s", head: "Lives", render: (r: any) => r.scope },
                  { key: "b", head: "", render: (r: any) => (r.blocks_scaling ? <Badge kind="bad">blocks scaling</Badge> : <Badge kind="ok">fine</Badge>) },
                  { key: "x", head: "What goes wrong / what to do", render: (r: any) => <span className="muted small">{r.consequence} {r.remedy}</span> },
                ]}
              />
            </div>
          )}
        </AsyncView>
      </Card>
      <Card title="How many servers will you need?">
        <div className="grid g4">
          <NumberInput label="Busiest expected requests per second" value={rps} onChange={setRps} min={0.1} step="0.5" />
          <NumberInput label="One server handles (per second)" value={per} onChange={setPer} min={0.1} hint="Leave empty to use the last passing load test" />
          <NumberInput label="Spare room (%)" value={head} onChange={setHead} min={0} max={89} />
          <NumberInput label="Database connections allowed" value={dbc} onChange={setDbc} min={5} />
        </div>
        <div className="mt"><Button variant="primary" loading={calc.busy} disabled={!rps} onClick={() => calc.run()}>Work it out</Button></div>
        {needsMeasure && <Alert kind="info" title="Spandrel has not measured one server yet">{needsMeasure} Run a load test under Release and testing, or type a figure above.</Alert>}
        {plan && (
          <div className="mt col gap-sm">
            <div className="grid g3">
              <Stat label="Servers needed" value={plan.nodes_needed} detail={`${plan.per_node_basis}`} />
              <Stat label="Database connections" value={`${plan.db_connections_needed}/${plan.db_connections_available}`} kind={plan.database_ok ? "ok" : "bad"} />
              <Stat label="Spare room" value={`${fmtNum(plan.headroom * 100, 0)}%`} />
            </div>
            {plan.warnings.map((w: string) => <Alert key={w} kind="warn">{w}</Alert>)}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ═════════════ Packages ═════════════ */
function Packages() {
  const man = useAsync(() => api.get("/ops/dependencies/manifests"), []);
  const health = useAsync(() => api.get("/ops/dependencies/health"), []);
  const lock = useAsync(() => api.get("/ops/dependencies/lock"), []);
  const net = useAsync(() => api.get("/ops/dependencies/connectivity"), []);
  const off = useAsync(() => api.get("/ops/dependencies/offline"), []);
  const { can } = useSession();
  const toast = useToast();
  const [tree, setTree] = useState<any>(null);
  const [verify, setVerify] = useState<any>(null);
  const save = useAction(async () => { const r = await api.post("/ops/dependencies/lock"); toast.ok(`Recorded ${r.packages} packages`); lock.reload(); }, { onError: toast.fail });
  const ver = useAction(async () => { try { setVerify(await api.get("/ops/dependencies/lock/verify")); } catch (e: any) { if (e?.status === 404) setVerify({ none: true }); else throw e; } }, { onError: toast.fail });
  const dl = useAction(async () => { const t = await api.text("GET", "/ops/dependencies/lock", undefined, { format: "text" }); saveText(t, "spandrel-requirements.lock"); }, { onError: toast.fail });
  const show = useAction(async (p: string) => setTree({ p, tree: await api.get(`/ops/dependencies/tree/${p}`, { depth: 3 }) }), { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <AsyncView state={health}>
        {(h) => (
          <>
            <div className="grid g4">
              <Stat label="Health" value={<Verdict value={h.verdict} />} detail={`Score ${fmtNum(h.score, 0)} of 100`} />
              <Stat label="Checked" value={h.checked} detail={`Python ${h.python}`} />
              <Stat label="To review (copyleft)" value={h.licences.copyleft_to_review.length} kind={h.licences.copyleft_to_review.length ? "warn" : "ok"} />
              <Stat label="Missing manifest files" value={h.missing_manifests.length} kind={h.missing_manifests.length ? "bad" : "ok"} />
            </div>
            <Card title="Packages">
              <Table
                compact
                rows={h.packages}
                rowKey={(r: any) => r.package}
                cols={[
                  { key: "p", head: "Package", render: (r: any) => <button className="linklike" onClick={() => show.run(r.package)}>{r.package}</button> },
                  { key: "g", head: "Group", render: (r: any) => <span className="muted">{r.group}</span> },
                  { key: "q", head: "Wanted", render: (r: any) => <code>{r.required}</code> },
                  { key: "i", head: "Installed", render: (r: any) => (r.installed ? <code>{r.installed}</code> : <span className="muted">not installed</span>) },
                  { key: "s", head: "State", render: (r: any) => <StatusBadge status={r.status === "ok" ? "ok" : r.status === "missing" ? "unknown" : "failed"} label={titleCase(r.status)} /> },
                ]}
              />
            </Card>
          </>
        )}
      </AsyncView>
      <AsyncView state={man}>
        {(m) => <Details summary={`${m.findings.length} notes on the requirement files (${m.pinned_exactly} pinned exactly, ${m.bounded} bounded)`}><Findings items={m.findings.map((f: any) => ({ severity: f.severity, title: f.package, body: f.problem }))} /></Details>}
      </AsyncView>
      <Card title="Exact versions in use" sub="Recording them lets another machine install precisely the same set" actions={<div className="row gap-sm"><Button size="xs" loading={ver.busy} onClick={() => ver.run()}>Compare with this machine</Button><Button size="xs" onClick={() => dl.run()}>Download</Button>{can("ops.admin") && <Button size="xs" variant="primary" loading={save.busy} onClick={() => save.run()}>Record now</Button>}</div>}>
        <AsyncView state={lock}>{(l) => <div className="small muted">{l.packages.length} packages · fingerprint <code>{String(l.fingerprint).slice(0, 16)}…</code> · Python {l.python} on {l.platform}</div>}</AsyncView>
        {verify && (verify.none ? <div className="mt"><Alert kind="info">No lock has been recorded yet.</Alert></div> : <pre className="code mt" style={{ whiteSpace: "pre-wrap", padding: 10 }}>{JSON.stringify(verify, null, 2)}</pre>)}
      </Card>
      <div className="grid g2">
        <Card title="Connected to the internet?">
          <AsyncView state={net}>
            {(d) => (
              <div className="col gap-sm">
                <Alert kind="info" title={`Mode: ${titleCase(d.mode)}`}>{d.advice}</Alert>
                {d.checks.map((c: any) => <div key={c.target} className="row between small"><span>{c.target}</span><StatusBadge status={c.tcp ? "ok" : "failed"} label={c.tcp ? `${fmtNum(c.ms, 0)} ms` : c.dns ? "Blocked" : "No DNS"} /></div>)}
              </div>
            )}
          </AsyncView>
        </Card>
        <Card title="Offline installation">
          <AsyncView state={off}>
            {(d) => (
              <div className="col gap-sm">
                <div className="row between small"><span>Install without internet</span><StatusBadge status={d.ready_to_install_offline ? "ok" : "unknown"} label={d.ready_to_install_offline ? "Ready" : "Not ready"} /></div>
                <div className="row between small"><span>Run without internet</span><StatusBadge status={d.ready_to_run_offline ? "ok" : "unknown"} label={d.ready_to_run_offline ? "Ready" : "Not ready"} /></div>
                {d.problems.map((p: string) => <div key={p} className="muted small">• {p}</div>)}
              </div>
            )}
          </AsyncView>
        </Card>
      </div>
      {tree && (
        <Modal title={`What ${tree.p} brings with it`} onClose={() => setTree(null)}>
          <pre className="code" style={{ whiteSpace: "pre-wrap", padding: 10 }}>{typeof tree.tree === "string" ? tree.tree : JSON.stringify(tree.tree, null, 2)}</pre>
        </Modal>
      )}
    </div>
  );
}

/* ═════════════ Database changes ═════════════ */
function Migrations() {
  const m = useAsync(() => api.get("/ops/migrations"), []);
  const hist = useAsync(() => api.get("/ops/migrations/history"), []);
  const port = useAsync(() => api.get("/ops/migrations/portability"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [rehearsal, setRehearsal] = useState<any>(null);
  const [back, setBack] = useState<number | null>(null);
  const [phrase, setPhrase] = useState("");
  const [rbPlan, setRbPlan] = useState<any>(null);
  const [skip, setSkip] = useState(false);
  const admin = can("ops.admin");
  const refresh = () => { m.reload(); hist.reload(); };
  const rehearse = useAction(async () => setRehearsal(await api.post("/ops/migrations/rehearse", { direction: "up" })), { onError: toast.fail });
  const apply = useAction(
    async () => {
      const ok = await confirm({ title: "Update the database", body: "A backup is taken first. The update is all-or-nothing: if any step fails, nothing is changed.", confirm: "Update now", danger: true });
      if (!ok) return;
      const r = await api.post("/ops/migrations/apply", { require_rehearsal: true });
      toast.ok(r.ran?.length ? `Applied ${r.ran.length} change${r.ran.length === 1 ? "" : "s"}` : r.message || "Done");
      refresh();
    },
    { onError: toast.fail },
  );
  const planBack = useAction(async (v: number) => { setBack(v); setPhrase(""); setRbPlan(await api.get("/ops/migrations/plan", { direction: "down", target: v })); }, { onError: toast.fail });
  const doBack = useAction(
    async () => {
      await api.post("/ops/migrations/rollback", { target: back, confirm: phrase, skip_backup: skip });
      toast.ok(`Rolled back to version ${back}`);
      setBack(null);
      refresh();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={m}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="State" value={<Verdict value={d.state} />} detail={d.advice} />
              <Stat label="Database is at" value={`v${d.current_version}`} detail={`This release expects v${d.latest_version}`} kind={d.current_version === d.latest_version ? "ok" : "warn"} />
              <Stat label="Waiting to apply" value={d.pending.length} kind={d.pending.length ? "warn" : "ok"} />
              <Stat label="Tables" value={d.tables} detail={d.missing_tables.length ? `${d.missing_tables.length} missing` : "all present"} kind={d.missing_tables.length ? "bad" : ""} />
            </div>
            {d.checksum_drift.length > 0 && <Alert kind="bad" title="An applied change was edited afterwards">Versions {d.checksum_drift.join(", ")} no longer match what was run. Do not continue until you know why.</Alert>}
            {d.unknown_to_this_release.length > 0 && <Alert kind="warn" title="The database is newer than this release">Do not start an older release against it.</Alert>}
            {admin && (
              <Card title="Bring the database up to date" sub="Rehearse on a copy first. Only then apply.">
                <div className="row gap-sm">
                  <Button loading={rehearse.busy} onClick={() => rehearse.run()}>Rehearse on a copy</Button>
                  <Button variant="primary" loading={apply.busy} disabled={!d.pending.length} onClick={() => apply.run()}>Apply {d.pending.length || "no"} pending</Button>
                </div>
                {rehearsal && (
                  <div className="mt">
                    <Alert kind={rehearsal.ok ? "ok" : "bad"} title={rehearsal.ok ? "The rehearsal went cleanly" : "The rehearsal failed"}>
                      {rehearsal.message || (rehearsal.ok ? `Ran in ${fmtNum(rehearsal.seconds, 1)} s; integrity ${rehearsal.integrity}.` : rehearsal.error)}
                    </Alert>
                  </div>
                )}
              </Card>
            )}
            <Card title="Every database change">
              <Table
                compact
                rows={d.migrations}
                rowKey={(r: any) => String(r.version)}
                cols={[
                  { key: "v", head: "Version", render: (r: any) => <b>v{r.version}</b> },
                  { key: "n", head: "Name", render: (r: any) => r.name },
                  { key: "s", head: "State", render: (r: any) => <StatusBadge status={r.state === "applied" ? "applied" : "pending"} label={titleCase(r.state)} /> },
                  { key: "a", head: "Applied", render: (r: any) => (r.applied_at ? fmtRel(r.applied_at) : "—") },
                  { key: "x", head: "Statements", num: true, render: (r: any) => r.statements },
                  { key: "r", head: "", render: (r: any) => admin && r.state === "applied" && r.reversible && r.version > 1 && r.version === d.current_version && <Button size="xs" variant="ghost" onClick={() => planBack.run(r.version - 1)}>Undo this one</Button> },
                ]}
              />
            </Card>
          </>
        )}
      </AsyncView>
      <Card title="What has been run">
        <AsyncView state={hist}>
          {(d) => d.runs.length ? <Table compact rows={d.runs} rowKey={(r: any) => r.id} cols={[{ key: "t", head: "When", render: (r: any) => fmtDateTime(r.started_at) }, { key: "a", head: "Action", render: (r: any) => titleCase(r.action) }, { key: "v", head: "From → to", render: (r: any) => `v${r.from_version} → v${r.to_version}` }, { key: "s", head: "Result", render: (r: any) => <StatusBadge status={r.status} /> }, { key: "w", head: "By", render: (r: any) => r.actor }, { key: "e", head: "", render: (r: any) => <span className="muted small">{r.error}</span> }]} /> : <Empty title="Nothing has been run through this screen yet" />}
        </AsyncView>
      </Card>
      <AsyncView state={port}>
        {(p) => <Details summary="Moving to PostgreSQL later"><div className="small soft">{p.note}</div>{p.constructs.map((c: any) => <div key={c.construct} className="small mt-sm"><code>{c.construct}</code> in {c.migrations.length} changes</div>)}</Details>}
      </AsyncView>
      {back !== null && (
        <Modal title={`Roll back to version ${back}`} size="narrow" onClose={() => setBack(null)} footer={<><Button onClick={() => setBack(null)}>Cancel</Button><Button variant="danger" loading={doBack.busy} disabled={!phrase.trim()} onClick={() => doBack.run()}>Roll back</Button></>}>
          <div className="col gap">
            {rbPlan && (rbPlan.rows_lost ? <Alert kind="bad" title={`This permanently deletes ${num(rbPlan.rows_lost)} rows`}>From: {rbPlan.data_lost.map((t: any) => t.table || t).slice(0, 8).join(", ")}</Alert> : <Alert kind="info">No data is lost by this step.</Alert>)}
            <TextInput label={rbPlan?.rows_lost ? "Type DROP DATA to confirm" : "Type ROLLBACK to confirm"} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
            <Check checked={skip} onChange={setSkip}>Skip the safety backup (not recommended)</Check>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function PlatformOps() {
  useTitle("Servers and database");
  const [tab, setTab] = useState("scaling");
  return (
    <div className="page">
      <PageHead eyebrow="Operations" title="Servers and database" lead="How many servers are running, which packages they run on, and the controlled way to change the database." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "scaling", label: "Servers" }, { id: "packages", label: "Packages" }, { id: "migrations", label: "Database changes" }]} />
      <div className="mt">
        {tab === "scaling" && <Scaling />}
        {tab === "packages" && <Packages />}
        {tab === "migrations" && <Migrations />}
      </div>
    </div>
  );
}
