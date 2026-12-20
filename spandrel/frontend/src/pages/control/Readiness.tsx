import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useTitle } from "../../lib/hooks";
import { fmtNum, saveBlob, titleCase } from "../../lib/format";
import { moduleName } from "../../lib/labels";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Details,
  Empty,
  PageHead,
  Progress,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextInput,
} from "../../ui/kit";
import { Findings, num, pct, Verdict } from "./common";

const STATES = ["GREEN", "YELLOW", "BLACK", "RED"];
const MEANING: Record<string, string> = {
  GREEN: "Built and tested here",
  YELLOW: "Built, but only checked against stand-ins",
  BLACK: "Built, but needs something this machine does not have",
  RED: "Not built yet",
};

function Register() {
  const sum = useAsync(() => api.get("/adm/register/summary"), []);
  const mods = useAsync(() => api.get("/adm/register/modules"), []);
  const gate = useAsync(() => api.get("/adm/register/gate"), []);
  const drift = useAsync(() => api.get("/adm/register/drift"), []);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [module, setModule] = useState("");
  const dq = useDebounced(q);
  const feats = useAsync(() => api.get("/adm/register/features", { q: dq, status, module }), [dq, status, module]);
  const toast = useToast();
  const dl = useAction(async () => { const f = await api.blob("GET", "/adm/register/export", undefined, { status, module }); saveBlob(f.blob, f.filename.replace(/^silas-/, "spandrel-")); }, { onError: toast.fail });
  return (
    <div className="col gap-lg">
      <AsyncView state={sum}>
        {(s) => (
          <>
            <div className="grid g4">
              <Stat label="Features in the plan" value={num(s.total)} />
              <Stat label="Built" value={pct(s.delivered_share, true)} detail={`${num(s.delivered)} of ${num(s.total)}`} />
              <Stat label="Ready to release" value={pct(s.release_complete_share, true)} detail={`${num(s.release_complete)} complete with screens`} kind={s.release_complete_share > 0.9 ? "ok" : "warn"} />
              <Stat label="Still need a screen" value={num(s.ui_pending)} kind={s.ui_pending ? "warn" : "ok"} />
            </div>
            <div className="grid g4">
              {STATES.map((k) => (
                <Card key={k} tight>
                  <div className="row between"><StatusBadge status={k.toLowerCase()} label={k} /><b>{num(s.by_status[k])}</b></div>
                  <div className="muted small mt-sm">{MEANING[k]}</div>
                </Card>
              ))}
            </div>
          </>
        )}
      </AsyncView>
      <AsyncView state={gate}>
        {(g) => (
          <Alert kind={g.ready ? "ok" : "warn"} title={g.ready ? "These modules pass the release check" : `Not ready to release: ${g.total_reasons} reasons`}>
            {!g.ready && (
              <Details summary={`Show the first ${Math.min(10, g.reasons.length)}`}>
                <ul className="small">{g.reasons.slice(0, 10).map((r: any) => <li key={r.code}><code>{r.code}</code> {r.reason}</li>)}</ul>
              </Details>
            )}
          </Alert>
        )}
      </AsyncView>
      <AsyncView state={drift}>
        {(d) =>
          d.clean ? (
            <Alert kind="ok">The register agrees with the code: {d.routes_checked} routes checked.</Alert>
          ) : (
            <Alert kind="warn" title={`The register disagrees with the code in ${d.total} place${d.total === 1 ? "" : "s"}`}>
              <ul className="small">{d.problems.slice(0, 6).map((p: any, i: number) => <li key={i}><code>{p.code}</code> {p.detail}</li>)}</ul>
            </Alert>
          )
        }
      </AsyncView>
      <Card title="By module">
        <AsyncView state={mods}>
          {(d) => (
            <Table
              compact
              rows={d.modules}
              rowKey={(r: any) => r.module}
              onRow={(r: any) => setModule(module === r.module ? "" : r.module)}
              selected={(r: any) => r.module === module}
              cols={[
                { key: "m", head: "Module", render: (r: any) => <div><b>{r.module}</b> <span className="muted">{r.name}</span></div> },
                { key: "t", head: "Features", num: true, render: (r: any) => r.total },
                { key: "b", head: "Built", render: (r: any) => <div style={{ minWidth: 120 }}><Progress value={r.delivered_share * 100} kind={r.delivered_share > 0.95 ? "ok" : "warn"} /></div> },
                { key: "g", head: "Green", num: true, render: (r: any) => r.green },
                { key: "y", head: "Yellow", num: true, render: (r: any) => r.yellow },
                { key: "k", head: "Black", num: true, render: (r: any) => r.black },
                { key: "r", head: "Red", num: true, render: (r: any) => (r.red ? <Badge kind="bad">{r.red}</Badge> : 0) },
                { key: "u", head: "Need screens", num: true, render: (r: any) => (r.ui_pending ? <Badge kind="warn">{r.ui_pending}</Badge> : 0) },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card title={module ? `Features in ${module}` : "Every feature"} actions={<Button size="xs" loading={dl.busy} onClick={() => dl.run()}>Download as spreadsheet</Button>}>
        <div className="row gap-sm wrap mb">
          <div style={{ flex: 1, minWidth: 220 }}><TextInput placeholder="Search by code or name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={status} onChange={setStatus} placeholder="Any state" options={STATES.map((s) => ({ value: s, label: `${s}: ${MEANING[s]}` }))} />
          {module && <Button size="sm" onClick={() => setModule("")}>Clear module filter</Button>}
        </div>
        <AsyncView state={feats}>
          {(d) => {
            const rows = d.features || d.items || d.results || [];
            return rows.length ? (
              <Table
                compact
                rows={rows.slice(0, 200)}
                rowKey={(r: any) => r.code}
                cols={[
                  { key: "c", head: "Code", render: (r: any) => <code>{r.code}</code> },
                  { key: "n", head: "Feature", render: (r: any) => <div><b>{r.name}</b>{r.limitation && <div className="muted small">{r.limitation}</div>}</div> },
                  { key: "s", head: "State", render: (r: any) => <StatusBadge status={String(r.status).toLowerCase()} label={r.status} /> },
                  { key: "u", head: "Screen", render: (r: any) => (r.ui_required ? (r.release_complete ? <Badge kind="ok">done</Badge> : <Badge kind="warn">needed</Badge>) : <span className="muted">not needed</span>) },
                ]}
              />
            ) : (
              <Empty title="Nothing matches" />
            );
          }}
        </AsyncView>
      </Card>
    </div>
  );
}

function Dependencies() {
  const dep = useAsync(() => api.get("/adm/dependencies"), []);
  const deg = useAsync(() => api.get("/adm/dependencies/degradations"), []);
  const ext = useAsync(() => api.get("/adm/dependencies/external"), []);
  const black = useAsync(() => api.get("/adm/dependencies/black"), []);
  const off = useAsync(() => api.get("/adm/dependencies/offline"), []);
  return (
    <div className="col gap-lg">
      <AsyncView state={dep}>
        {(d) => (
          <div className="grid g4">
            <Stat label="Overall" value={<Verdict value={d.verdict} />} />
            <Stat label="Packages present" value={`${d.packages.ok}/${d.packages.ok + d.packages.missing}`} kind={d.packages.missing ? "warn" : "ok"} />
            <Stat label="Needed to start" value={d.core_ok ? "All present" : "Missing"} kind={d.core_ok ? "ok" : "bad"} />
            <Stat label="Tools missing" value={d.tools_missing.length} detail={d.tools_missing.join(", ") || undefined} kind={d.tools_missing.length ? "warn" : "ok"} />
          </div>
        )}
      </AsyncView>
      <Card title="What stops working without each package" sub="Spandrel keeps running; these abilities fall back or switch off">
        <AsyncView state={deg}>
          {(d) =>
            d.healthy ? (
              <Alert kind="ok">Nothing is degraded.</Alert>
            ) : (
              <Table
                compact
                rows={d.services}
                rowKey={(r: any) => r.service}
                cols={[
                  { key: "s", head: "Area", render: (r: any) => <b>{moduleName(r.service)}</b> },
                  { key: "m", head: "Missing", render: (r: any) => <span className="small">{r.missing.join(", ")}</span> },
                  { key: "c", head: "Affects", render: (r: any) => <span className="muted small">{r.capabilities_at_risk.map((c: string) => c.replace(/_/g, " ")).join(", ")}</span> },
                  { key: "f", head: "Meanwhile", render: (r: any) => <span className="muted small">{r.fallback}</span> },
                ]}
              />
            )
          }
        </AsyncView>
      </Card>
      <div className="grid g2">
        <Card title="Connected systems and folders">
          <AsyncView state={ext}>
            {(d) => (
              <div className="col gap-sm">
                {d.systems.map((s: any) => (
                  <div key={s.name} className="row between small"><span><b>{titleCase(s.name)}</b> <span className="muted">{s.detail}</span></span><StatusBadge status={s.ok ? "ok" : "failed"} /></div>
                ))}
                {Object.entries<any>(d.storage).map(([k, v]) => (
                  <div key={k} className="row between small"><span><b>{titleCase(k)}</b> <span className="muted">{fmtNum(v.free_gb, 1)} GB free</span></span><StatusBadge status={v.exists && v.writable ? "ok" : "failed"} label={v.exists ? (v.writable ? "Writable" : "Read only") : "Missing"} /></div>
                ))}
                {d.tools.map((t: any) => (
                  <div key={t.name} className="row between small"><b>{t.name}</b><StatusBadge status={t.installed ? "ok" : "unknown"} label={t.installed ? "Installed" : "Not installed"} /></div>
                ))}
              </div>
            )}
          </AsyncView>
        </Card>
        <Card title="Can it run with no internet?">
          <AsyncView state={off}>
            {(d) => (
              <div className="col gap-sm">
                <Alert kind={d.ready ? "ok" : "warn"}>{d.ready ? "Yes: everything needed is on this machine." : `Not yet: ${d.problems.length} thing${d.problems.length === 1 ? "" : "s"} to sort out.`}</Alert>
                {d.checks.map((c: any) => (
                  <div key={c.check} className="row between small"><span>{c.check}<div className="muted">{c.detail}</div></span><StatusBadge status={c.ok ? "pass" : "fail"} /></div>
                ))}
              </div>
            )}
          </AsyncView>
        </Card>
      </div>
      <Card title="Things that cannot be tested on this machine" sub="Each has the exact steps to prove it on the right machine">
        <AsyncView state={black}>
          {(d) => (
            <div className="col gap-sm">
              {d.items.map((i: any) => (
                <Details key={i.id} summary={<span><b>{i.id}</b> <span className="muted">· {i.features.length} features · {i.can_try_now ? "can be tried now" : "blocked"}</span></span>}>
                  <div className="small soft">{i.missing_text}</div>
                  {i.absent?.length > 0 && <div className="small mt-sm">Missing: {i.absent.join(", ")}</div>}
                </Details>
              ))}
            </div>
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

export default function Readiness() {
  useTitle("Release readiness");
  const [tab, setTab] = useState("register");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Release readiness"
        lead="An honest account of what Spandrel does today, what has only been tried against stand-ins, and what is still missing."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "register", label: "Feature register" }, { id: "deps", label: "Dependencies" }]} />
      <div className="mt">{tab === "register" ? <Register /> : <Dependencies />}</div>
    </div>
  );
}
