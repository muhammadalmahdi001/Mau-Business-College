// A58 BKP — the continuity desk: is the college able to recover? Backup jobs and runs, encryption and integrity, retention, recovery time and recovery point targets, restore drills and point-in-time recovery,
// written recovery procedures and live exercises, alerts and critical dependencies, and the business continuity plan with its versions.
// Real routes (under /registry-bkp39): GET|POST /db-jobs|/file-jobs|/config-jobs, POST /…-jobs/:id/active, GET /file-jobs/scope, GET|POST /config-snapshots, GET /config-snapshots/:id/compare,
// GET /runs, POST /runs/:id/encryption|/runs/:id/verify, GET /encryption-check, POST /encryption-check/alert, GET /integrity/unverified|/integrity/damaged, GET /history, GET /access-log|/access-policy,
// GET|POST /retention, POST /retention/sweep, GET|POST /recovery-targets, GET /recovery-targets/rto-report|/recovery-targets/rpo-report, POST /recovery-targets/rpo|/recovery-targets/rpo-alert,
// GET|POST /drills, POST /drills/:id/complete|/drills/remind, GET|POST /pitr, POST /pitr/archived|/pitr/can-recover, GET /procedures/coverage|/procedures/current/:scenario, POST /procedures|/procedures/:id/approve,
// GET|POST /exercises, GET /exercises/:id, POST /exercises/:id/tick|/exercises/:id/close|/exercises/:id/reconcile, GET|POST /alert-routes, POST /alert-routes/:id/remove, GET /alerts, POST /alerts/:id/resolve|/alerts/escalate,
// GET|POST /dependencies, GET /dependencies/gaps, POST /dependencies/:id/retire, GET /failover-readiness, POST /continuity|/continuity/:id/approve, GET /continuity/versions|/continuity/current|/continuity/diff|/continuity/reviews-due,
// POST /audit-report. The server decides who may act. Replaces generated forms for BKP001–BKP015 and DR/continuity checks.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  TabPanel,
  Tabs,
  useAction,
  useGet,
  when,
} from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  Meter,
  SubHead,
  TwoStep,
  plural,
  useCall,
} from "../../components/portal/ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  KeyValue,
  NumberField,
  PageHeader,
  Segmented,
  Steps,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  toLocalInput,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Choose, Dot, Explain, Timeline } from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-bkp39";
const TABS = [
  { id: "ready", label: "Readiness" },
  { id: "jobs", label: "Backup jobs" },
  { id: "runs", label: "Runs and integrity" },
  { id: "targets", label: "Recovery targets" },
  { id: "drills", label: "Drills and point-in-time" },
  { id: "proc", label: "Procedures and exercises" },
  { id: "alerts", label: "Alerts and dependencies" },
  { id: "plan", label: "Continuity plan" },
];
const KINDS = [
  { id: "db", label: "Database", path: "db-jobs" },
  { id: "files", label: "Files", path: "file-jobs" },
  { id: "config", label: "Configuration", path: "config-jobs" },
];
const mins = (m: number) =>
  m >= 1440 && m % 1440 === 0
    ? `${m / 1440} day${m / 1440 === 1 ? "" : "s"}`
    : m >= 60 && m % 60 === 0
      ? `${m / 60} hour${m / 60 === 1 ? "" : "s"}`
      : `${m} minutes`;
const ago = (iso: string) => {
  const t = new Date(iso).getTime();
  if (!t) return "never";
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60
    ? `${m} minutes ago`
    : m < 2880
      ? `${Math.round(m / 60)} hours ago`
      : `${Math.round(m / 1440)} days ago`;
};

/* ---------- readiness ---------- */
function ReadyTab({ go }: { go: (t: string) => void }) {
  const fo = useGet<Rec>(`${B}/failover-readiness`);
  const enc = useGet<Rec>(`${B}/encryption-check`);
  const unv = useGet<unknown>(`${B}/integrity/unverified`);
  const dmg = useGet<unknown>(`${B}/integrity/damaged`);
  const rpo = useGet<unknown>(`${B}/recovery-targets/rpo-report`);
  const rto = useGet<unknown>(`${B}/recovery-targets/rto-report`);
  const al = useGet<unknown>(`${B}/alerts`);
  const f = rec(fo.data);
  const checks = asArr<Rec>(f, "checks", "items");
  const gaps = asArr<Rec>(enc.data, "gaps", "runs");
  const rpoRows = asArr<Rec>(rpo.data);
  const rtoRows = asArr<Rec>(rto.data);
  const rpoBad = rpoRows.filter((r) => r.withinRpo === false).length;
  const rtoMissed = rtoRows.filter((r) => str(r.status) === "missed").length;
  const never = rtoRows.filter((r) => str(r.status) === "never exercised").length;
  const items = [
    {
      id: "enc",
      t: "Backups are encrypted",
      ok: gaps.length === 0,
      v: gaps.length ? `${gaps.length} not encrypted` : "All encrypted",
      tab: "runs",
    },
    {
      id: "unv",
      t: "Backups have been checked",
      ok: asArr(unv.data).length === 0,
      v: `${asArr(unv.data).length} unchecked this week`,
      tab: "runs",
    },
    {
      id: "dmg",
      t: "No damaged backups",
      ok: asArr(dmg.data).length === 0,
      v: `${asArr(dmg.data).length} damaged`,
      tab: "runs",
    },
    {
      id: "rpo",
      t: "Newest backups within each service's limit",
      ok: rpoBad === 0,
      v: rpoBad ? `${plural(rpoBad, "service")} too old` : "All within limit",
      tab: "targets",
    },
    {
      id: "rto",
      t: "Recovery times proven by exercise",
      ok: rtoMissed === 0 && never === 0,
      v: `${rtoMissed} missed, ${never} never tried`,
      tab: "proc",
    },
    {
      id: "al",
      t: "No open backup alerts",
      ok: asArr(al.data).length === 0,
      v: `${asArr(al.data).length} open`,
      tab: "alerts",
    },
  ];
  const ok = items.filter((i) => i.ok).length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure
          label="Areas in good shape"
          value={`${ok} of ${items.length}`}
          tone={ok === items.length ? "ok" : ok >= 4 ? "warn" : "danger"}
        />
        <Figure
          label="Services past their backup limit"
          value={rpoBad}
          tone={rpoBad ? "danger" : "ok"}
        />
        <Figure
          label="Open alerts"
          value={asArr(al.data).length}
          tone={asArr(al.data).length ? "danger" : "ok"}
        />
        <Figure
          label="Damaged backups"
          value={asArr(dmg.data).length}
          tone={asArr(dmg.data).length ? "danger" : "ok"}
        />
      </FigureRow>
      <Meter
        value={ok}
        max={items.length}
        label="Recovery readiness"
        tone={ok === items.length ? "ok" : ok >= 4 ? "warn" : "danger"}
      />
      <Card title="Where to look next">
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <Dot tone={i.ok ? "ok" : "warn"} text={`${i.t}: ${i.v}`} />
              {!i.ok && (
                <button type="button" className="text-navy underline" onClick={() => go(i.tab)}>
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Could we fail over today?">
        <Loaded q={fo}>
          {() =>
            checks.length > 0 ? (
              <ul className="divide-y divide-line text-sm">
                {checks.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Dot
                      tone={bool(first(c.ok, c.passed, c.ready)) ? "ok" : "danger"}
                      text={str(first(c.label, c.check, c.name))}
                    />
                    <span className="text-xs text-ink/60">{str(first(c.note, c.detail))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <KeyValue
                items={Object.entries(f)
                  .filter(([, v]) => typeof v !== "object")
                  .map(([k, v]) => ({ k: label(k), v: String(v) }))}
              />
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- jobs ---------- */
function JobKind({ kind, path, label: name }: { kind: string; path: string; label: string }) {
  const q = useGet<unknown>(`${B}/${path}`);
  const scope = useGet<Rec>(kind === "files" ? `${B}/file-jobs/scope` : null);
  const snaps = useGet<unknown>(kind === "config" ? `${B}/config-snapshots` : null);
  const act = useAction(() => {
    q.reload();
    snaps.reload();
  });
  const cmp = useCall<Rec>();
  const [f, setF] = useState({ name: "", every: "1440", target: "", keep: "30" });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const rows = asArr<Rec>(q.data);
  const sn = asArr<Rec>(snaps.data);
  const sc = rec(scope.data);
  return (
    <div className="space-y-3">
      <Fold title={`Add a ${name.toLowerCase()} backup job`} open={rows.length === 0}>
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/${path}`,
                "POST",
                {
                  name: f.name.trim(),
                  everyMinutes: Number(f.every),
                  target: f.target.trim(),
                  retainDays: Number(f.keep),
                  encrypted: true,
                },
                "Job added.",
              )
            )
              setF({ name: "", every: "1440", target: "", keep: "30" });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" value={f.name} onChange={set("name")} required />
            <Field
              label="Where it is stored"
              value={f.target}
              onChange={set("target")}
              required
              hint="A bucket or folder name."
            />
            <NumberField
              label="Run every"
              value={f.every}
              onChange={set("every")}
              min={5}
              suffix="minutes"
              hint={f.every ? `That is every ${mins(Number(f.every))}.` : undefined}
            />
            <NumberField
              label="Keep for"
              value={f.keep}
              onChange={set("keep")}
              min={1}
              max={3650}
              suffix="days"
            />
          </div>
          <Hint>Backups are always encrypted; an unencrypted job is refused.</Hint>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !f.name || !f.target}
          >
            Add job
          </button>
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No {name.toLowerCase()} backup jobs yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{str(r.name)}</p>
                    <span className="flex items-center gap-3">
                      {bool(r.due) && bool(r.enabled) && <Dot tone="warn" text="Due now" />}
                      <Toggle
                        label={bool(r.enabled) ? "On" : "Off"}
                        on={bool(r.enabled)}
                        disabled={act.busy}
                        onChange={(on) =>
                          act.run(
                            `${B}/${path}/${encodeURIComponent(str(r.id))}/active`,
                            "POST",
                            { enabled: on },
                            on ? "Switched on." : "Switched off.",
                          )
                        }
                      />
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink/60">
                    Every {mins(num(r.everyMinutes))} · stored in {str(r.target)} · kept{" "}
                    {num(r.retainDays)} days · {bool(r.encrypted) ? "encrypted" : "NOT encrypted"}
                    {r.nextRunAt ? ` · next ${when(str(r.nextRunAt))}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {kind === "files" && (
        <Card title="What the file backups cover">
          <Loaded q={scope}>
            {() => (
              <KeyValue
                items={Object.entries(sc).map(([k, v]) => ({
                  k: label(k),
                  v: Array.isArray(v)
                    ? v.join(", ")
                    : typeof v === "object"
                      ? JSON.stringify(v)
                      : String(v),
                }))}
              />
            )}
          </Loaded>
        </Card>
      )}
      {kind === "config" && (
        <div className="space-y-2">
          <SubHead
            title="Configuration snapshots"
            action={
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={act.busy}
                onClick={() => act.run(`${B}/config-snapshots`, "POST", {}, "Snapshot taken.")}
              >
                Take a snapshot now
              </button>
            }
          />
          <Loaded q={snaps}>
            {() =>
              sn.length === 0 ? (
                <Empty>No snapshots yet.</Empty>
              ) : (
                <DataTable
                  caption="Configuration snapshots"
                  rows={sn}
                  rowKey={(r) => str(r.id)}
                  pageSize={6}
                  initialSort={{ key: "at", dir: -1 }}
                  columns={[
                    {
                      key: "at",
                      head: "Taken",
                      cell: (r) => when(str(first(r.createdAt, r.takenAt))),
                      sort: (r) => str(first(r.createdAt, r.takenAt)),
                    },
                    {
                      key: "n",
                      head: "Settings captured",
                      align: "right",
                      cell: (r) => num(first(r.items, r.count, r.settings)),
                    },
                    {
                      key: "c",
                      head: "",
                      cell: (r) => (
                        <button
                          type="button"
                          className="text-sm underline"
                          onClick={() =>
                            cmp.call(
                              `${B}/config-snapshots/${encodeURIComponent(str(r.id))}/compare`,
                            )
                          }
                        >
                          Compare with now
                        </button>
                      ),
                    },
                  ]}
                />
              )
            }
          </Loaded>
          {cmp.err && (
            <p role="alert" className="text-sm text-red-700">
              {cmp.err}
            </p>
          )}
          {cmp.data && (
            <Card title="What changed since that snapshot">
              {asArr<Rec>(cmp.data, "changes", "differences").length === 0 ? (
                <p className="text-sm">Nothing has changed.</p>
              ) : (
                <DataTable
                  caption="Changes since the snapshot"
                  rows={asArr<Rec>(cmp.data, "changes", "differences")}
                  rowKey={(r, i) => str(first(r.key, r.name), String(i))}
                  columns={[
                    { key: "k", head: "Setting", cell: (r) => str(first(r.key, r.name)) },
                    { key: "b", head: "Then", cell: (r) => str(first(r.then, r.before, r.old)) },
                    { key: "n", head: "Now", cell: (r) => str(first(r.now, r.after, r.current)) },
                  ]}
                />
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function JobsTab() {
  const [kind, setKind] = usePersisted("a58.cont.jobkind", "db");
  const k = KINDS.find((x) => x.id === kind) ?? KINDS[0];
  return (
    <div className="space-y-4">
      <Segmented
        name="Kind of backup"
        value={kind}
        onChange={setKind}
        options={KINDS.map((x) => ({ id: x.id, label: x.label }))}
      />
      <JobKind key={k.id} kind={k.id} path={k.path} label={k.label} />
    </div>
  );
}

/* ---------- runs and integrity ---------- */
function RunsTab() {
  const [take, setTake] = useState("50");
  const runs = useGet<unknown>(`${B}/runs?take=${take}`, [take]);
  const unv = useGet<unknown>(`${B}/integrity/unverified`);
  const dmg = useGet<unknown>(`${B}/integrity/damaged`);
  const enc = useGet<Rec>(`${B}/encryption-check`);
  const ret = useGet<unknown>(`${B}/retention`);
  const acc = useGet<unknown>(`${B}/access-log`);
  const pol = useGet<Rec>(`${B}/access-policy`);
  const act = useAction(() => {
    runs.reload();
    unv.reload();
    dmg.reload();
    enc.reload();
    ret.reload();
  });
  const sweep = useCall<Rec>();
  const [open, setOpen] = useState("");
  const [sum, setSum] = useState("");
  const [key, setKey] = useState("1");
  const [days, setDays] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(runs.data);
  const ok = rows.filter((r) => str(r.status) === "success").length;
  const gaps = asArr<Rec>(enc.data, "gaps", "runs");
  const rr = asArr<Rec>(ret.data);
  const sw = rec(sweep.data);
  const accRows = asArr<Rec>(acc.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Recent runs" value={rows.length} />
        <Figure label="Succeeded" value={ok} tone="ok" />
        <Figure label="Failed" value={rows.length - ok} tone={rows.length - ok ? "danger" : "ok"} />
        <Figure label="Not encrypted" value={gaps.length} tone={gaps.length ? "danger" : "ok"} />
        <Figure
          label="Not yet checked"
          value={asArr(unv.data).length}
          tone={asArr(unv.data).length ? "warn" : "ok"}
        />
        <Figure
          label="Damaged"
          value={asArr(dmg.data).length}
          tone={asArr(dmg.data).length ? "danger" : "ok"}
        />
      </FigureRow>
      <Notice msg={act.msg} err={act.err} />
      <SubHead
        title="Backup runs"
        action={<NumberField label="Show" value={take} onChange={setTake} min={10} max={500} />}
      />
      <Loaded q={runs}>
        {() =>
          rows.length === 0 ? (
            <Empty>No backups have reported yet.</Empty>
          ) : (
            <>
              <DataTable
                caption="Backup runs"
                rows={rows}
                rowKey={(r) => str(r.id)}
                pageSize={10}
                initialSort={{ key: "at", dir: -1 }}
                columns={[
                  { key: "k", head: "Kind", cell: (r) => label(str(r.kind)) },
                  { key: "s", head: "Result", cell: (r) => <ToneBadge text={str(r.status)} /> },
                  {
                    key: "e",
                    head: "Encrypted",
                    cell: (r) => (
                      <Dot
                        tone={bool(r.encrypted) ? "ok" : "danger"}
                        text={bool(r.encrypted) ? `Key ${num(r.keyVersion)}` : "No"}
                      />
                    ),
                  },
                  {
                    key: "v",
                    head: "Checked",
                    cell: (r) =>
                      r.verifiedAt ? (
                        <Dot
                          tone={r.verifiedOk === false ? "danger" : "ok"}
                          text={r.verifiedOk === false ? "Damaged" : ago(str(r.verifiedAt))}
                        />
                      ) : (
                        <span className="text-ink/50">not yet</span>
                      ),
                  },
                  {
                    key: "at",
                    head: "Started",
                    cell: (r) => when(str(r.startedAt)),
                    sort: (r) => str(r.startedAt),
                  },
                  {
                    key: "x",
                    head: "",
                    cell: (r) => (
                      <button
                        type="button"
                        className="text-sm underline"
                        aria-expanded={open === str(r.id)}
                        onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                      >
                        {open === str(r.id) ? "Close" : "Manage"}
                      </button>
                    ),
                  },
                ]}
              />
              {open && (
                <Card title="Manage this run">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Record the encryption</p>
                      <NumberField label="Key version" value={key} onChange={setKey} min={1} />
                      <div className="flex gap-3">
                        <button
                          className="btn-secondary disabled:opacity-50"
                          disabled={act.busy}
                          onClick={() =>
                            act.run(
                              `${B}/runs/${encodeURIComponent(open)}/encryption`,
                              "POST",
                              { encrypted: true, keyVersion: Number(key) },
                              "Recorded as encrypted.",
                            )
                          }
                        >
                          Encrypted
                        </button>
                        <button
                          className="btn-secondary disabled:opacity-50"
                          disabled={act.busy}
                          onClick={() =>
                            act.run(
                              `${B}/runs/${encodeURIComponent(open)}/encryption`,
                              "POST",
                              { encrypted: false },
                              "Recorded as not encrypted.",
                            )
                          }
                        >
                          Not encrypted
                        </button>
                      </div>
                    </div>
                    <form
                      className="space-y-2"
                      onSubmit={async (ev) => {
                        ev.preventDefault();
                        if (
                          await act.run(
                            `${B}/runs/${encodeURIComponent(open)}/verify`,
                            "POST",
                            { checksum: sum.trim() },
                            "Checked. See the result in the list.",
                          )
                        )
                          setSum("");
                      }}
                    >
                      <p className="text-sm font-medium">Check it against its fingerprint</p>
                      <Field
                        label="Checksum you computed"
                        value={sum}
                        onChange={setSum}
                        required
                        hint="From the stored file, using the same method as the backup job."
                      />
                      <button
                        className="btn-primary disabled:opacity-50"
                        disabled={act.busy || !sum.trim()}
                      >
                        Check
                      </button>
                    </form>
                  </div>
                </Card>
              )}
            </>
          )
        }
      </Loaded>
      {gaps.length > 0 && (
        <Banner tone="danger" title={`${plural(gaps.length, "backup")} not properly encrypted`}>
          <button
            type="button"
            className="mt-1 underline"
            disabled={act.busy}
            onClick={() =>
              act.run(
                `${B}/encryption-check/alert`,
                "POST",
                undefined,
                "The ICT office was alerted.",
              )
            }
          >
            Alert the ICT office
          </button>
        </Banner>
      )}
      <SubHead title="How long backups are kept" />
      <Loaded q={ret}>
        {() => (
          <div className="grid gap-3 sm:grid-cols-3">
            {rr.map((r) => (
              <Card key={str(r.kind)} title={label(str(r.kind))}>
                <p className="text-sm">
                  {r.retainDays === null ? "No job yet" : `${num(r.retainDays)} days`} ·{" "}
                  {plural(num(r.jobs), "job")}
                </p>
                <div className="mt-2 flex items-end gap-2">
                  <NumberField
                    label="Change to"
                    value={days[str(r.kind)] ?? ""}
                    onChange={(v) => setDays((d) => ({ ...d, [str(r.kind)]: v }))}
                    min={1}
                    max={3650}
                    suffix="days"
                  />
                  <button
                    className="btn-secondary disabled:opacity-50"
                    disabled={act.busy || !days[str(r.kind)]}
                    onClick={() =>
                      act.run(
                        `${B}/retention`,
                        "POST",
                        { kind: str(r.kind), retainDays: Number(days[str(r.kind)]) },
                        "Saved.",
                      )
                    }
                  >
                    Save
                  </button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Loaded>
      <Card title="Remove backups past their retention">
        <div className="flex flex-wrap gap-4">
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={sweep.busy}
            onClick={() => sweep.call(`${B}/retention/sweep`, "POST", { dryRun: true })}
          >
            Preview
          </button>
          <TwoStep
            danger
            label="Remove them"
            sure="Yes, remove"
            disabled={sweep.busy}
            onYes={async () => {
              const r = await sweep.call(`${B}/retention/sweep`, "POST", { dryRun: false });
              if (r) runs.reload();
            }}
          />
        </div>
        {sweep.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data && (
          <p role="status" className="mt-2 text-sm">
            {bool(sw.dryRun) ? "Would remove" : "Removed"}{" "}
            {num(first(sw.expired, sw.removed, sw.count, sw.wouldExpire))} backups.
          </p>
        )}
      </Card>
      <SubHead
        title="Who looked at backups"
        hint={str(rec(pol.data).summary, str(rec(pol.data).policy))}
      />
      <Loaded q={acc}>
        {() =>
          accRows.length === 0 ? (
            <Empty>No access recorded.</Empty>
          ) : (
            <Timeline
              items={accRows
                .slice(0, 15)
                .map((a, i) => ({
                  id: str(a.id, String(i)),
                  at: str(first(a.createdAt, a.when)),
                  title: label(str(first(a.action, a.what, "Viewed"))),
                  note: str(first(a.email, a.userId)),
                }))}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- recovery targets ---------- */
function TargetsTab() {
  const t = useGet<unknown>(`${B}/recovery-targets`);
  const rto = useGet<unknown>(`${B}/recovery-targets/rto-report`);
  const rpo = useGet<unknown>(`${B}/recovery-targets/rpo-report`);
  const act = useAction(() => {
    t.reload();
    rto.reload();
    rpo.reload();
  });
  const [f, setF] = useState({ service: "", tier: "2", rto: "240", rpo: "60", kind: "db" });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const rtoRows = asArr<Rec>(rto.data);
  const rpoRows = asArr<Rec>(rpo.data);
  const status = (s: string) => (s === "met" ? "ok" : s === "missed" ? "danger" : "warn");
  return (
    <div className="space-y-4">
      <Explain title="Two limits for every service">
        Recovery time: how long the service may be down. Recovery point: how much recent work we may
        lose, which means how old the newest backup may be. Tier 1 is the most important.
      </Explain>
      <Card title="Set a service's targets">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/recovery-targets`,
                "POST",
                {
                  service: f.service.trim(),
                  tier: Number(f.tier),
                  rtoMinutes: Number(f.rto),
                  rpoMinutes: Number(f.rpo),
                  backupKind: f.kind,
                },
                "Targets saved.",
              )
            )
              setF((x) => ({ ...x, service: "" }));
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Service" value={f.service} onChange={set("service")} required />
            <Choose
              labelText="Tier"
              value={f.tier}
              onChange={set("tier")}
              options={[1, 2, 3].map((n) => ({ id: String(n), label: `Tier ${n}` }))}
            />
            <NumberField
              label="Back within"
              value={f.rto}
              onChange={set("rto")}
              min={1}
              suffix="minutes"
              hint={f.rto ? mins(Number(f.rto)) : undefined}
            />
            <NumberField
              label="Lose at most"
              value={f.rpo}
              onChange={set("rpo")}
              min={1}
              suffix="minutes"
              hint={f.rpo ? mins(Number(f.rpo)) : undefined}
            />
            <Choose
              labelText="Backup it relies on"
              value={f.kind}
              onChange={set("kind")}
              options={KINDS.map((k) => ({ id: k.id, label: k.label }))}
            />
          </div>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !f.service.trim()}
          >
            Save targets
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead title="Recovery time: have we shown we can meet it?" />
      <Loaded q={rto}>
        {() =>
          rtoRows.length === 0 ? (
            <Empty>No services have targets yet.</Empty>
          ) : (
            <DataTable
              caption="Recovery time targets"
              rows={rtoRows}
              rowKey={(r) => str(r.service)}
              columns={[
                {
                  key: "s",
                  head: "Service",
                  cell: (r) => str(r.service),
                  sort: (r) => str(r.service),
                },
                {
                  key: "t",
                  head: "Tier",
                  align: "right",
                  cell: (r) => num(r.tier),
                  sort: (r) => num(r.tier),
                },
                { key: "r", head: "Target", cell: (r) => mins(num(r.rtoMinutes)) },
                {
                  key: "l",
                  head: "Last exercise took",
                  cell: (r) =>
                    r.lastExerciseMinutes === null || r.lastExerciseMinutes === undefined
                      ? "—"
                      : mins(num(r.lastExerciseMinutes)),
                },
                {
                  key: "st",
                  head: "Result",
                  cell: (r) => <Dot tone={status(str(r.status))} text={label(str(r.status))} />,
                },
              ]}
            />
          )
        }
      </Loaded>
      <SubHead
        title="Recovery point: are the newest backups recent enough?"
        action={
          <TwoStep
            label="Alert about missed tier 1 limits"
            sure="Yes, alert"
            disabled={act.busy}
            onYes={() =>
              act.run(
                `${B}/recovery-targets/rpo-alert`,
                "POST",
                undefined,
                "The ICT office was alerted.",
              )
            }
          />
        }
      />
      <Loaded q={rpo}>
        {() =>
          rpoRows.length === 0 ? (
            <Empty>No services have targets yet.</Empty>
          ) : (
            <>
              <BarList
                items={rpoRows.map((r) => ({
                  label: str(r.service),
                  value: num(r.newestBackupAgeMinutes, 0),
                }))}
                total={Math.max(
                  ...rpoRows.map((r) => Math.max(num(r.rpoMinutes), num(r.newestBackupAgeMinutes))),
                  1,
                )}
              />
              <DataTable
                caption="Recovery point targets"
                rows={rpoRows}
                rowKey={(r) => str(r.service)}
                columns={[
                  { key: "s", head: "Service", cell: (r) => str(r.service) },
                  { key: "l", head: "May lose at most", cell: (r) => mins(num(r.rpoMinutes)) },
                  {
                    key: "a",
                    head: "Newest backup is",
                    cell: (r) =>
                      r.newestBackupAgeMinutes === null
                        ? "none"
                        : `${mins(num(r.newestBackupAgeMinutes))} old`,
                  },
                  {
                    key: "w",
                    head: "Result",
                    cell: (r) => (
                      <Dot
                        tone={r.withinRpo === false ? "danger" : "ok"}
                        text={r.withinRpo === false ? "Too old" : "Within limit"}
                      />
                    ),
                  },
                ]}
              />
            </>
          )
        }
      </Loaded>
      <Hint>{plural(asArr(t.data).length, "service")} with targets.</Hint>
    </div>
  );
}

/* ---------- drills and PITR ---------- */
function DrillsTab() {
  const q = useGet<unknown>(`${B}/drills`);
  const pit = useGet<Rec>(`${B}/pitr`);
  const act = useAction(() => {
    q.reload();
    pit.reload();
  });
  const can = useCall<Rec>();
  const [area, setArea] = useState("");
  const [every, setEvery] = useState("90");
  const [first1, setFirst1] = useState(toLocalInput(new Date(Date.now() + 7 * 86400000)));
  const [done, setDone] = useState<string>("");
  const [passed, setPassed] = useState(true);
  const [taken, setTaken] = useState("");
  const [finds, setFinds] = useState("");
  const [ref, setRef] = useState("");
  const [on, setOn] = useState(true);
  const [win, setWin] = useState("24");
  const [target, setTarget] = useState(toLocalInput(new Date(Date.now() - 3600000)));
  const rows = asArr<Rec>(q.data);
  const p = rec(pit.data);
  const c = rec(can.data);
  return (
    <div className="space-y-4">
      <Explain title="A backup you have never restored is only a hope">
        A drill restores a backup into a safe place and checks it works. Schedule them, record the
        result and how long they took.
      </Explain>
      <Card title="Schedule a restore drill">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/drills`,
                "POST",
                {
                  area: area.trim(),
                  everyDays: Number(every),
                  firstDueAt: new Date(first1).toISOString(),
                },
                "Drill scheduled.",
              )
            )
              setArea("");
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label="What to restore"
              value={area}
              onChange={setArea}
              required
              hint="For example the main database."
            />
            <NumberField
              label="Repeat every"
              value={every}
              onChange={setEvery}
              min={1}
              max={365}
              suffix="days"
            />
            <Field
              label="First one due"
              type="datetime-local"
              value={first1}
              onChange={setFirst1}
              required
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !area.trim()}>
              Schedule
            </button>
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy}
              onClick={() => act.run(`${B}/drills/remind`, "POST", undefined, "Reminders sent.")}
            >
              Remind owners of due drills
            </button>
          </div>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead title="Drill schedule" />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No drills are scheduled.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                const left = inDays(str(r.nextDueAt));
                const late = left !== null && left < 0;
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{str(r.area)}</p>
                      <Dot
                        tone={late ? "danger" : left !== null && left <= 7 ? "warn" : "ok"}
                        text={
                          late ? `${-(left ?? 0)} days overdue` : `Due ${when(str(r.nextDueAt))}`
                        }
                      />
                    </div>
                    <p className="text-xs text-ink/60">
                      Every {num(r.everyDays)} days · last done{" "}
                      {r.lastDoneAt ? when(str(r.lastDoneAt)) : "never"}
                    </p>
                    <button
                      type="button"
                      className="mt-1 text-xs underline"
                      aria-expanded={done === id}
                      onClick={() => setDone(done === id ? "" : id)}
                    >
                      {done === id ? "Cancel" : "Record that we did it"}
                    </button>
                    {done === id && (
                      <form
                        className="mt-2 space-y-3 border-t border-line pt-3"
                        onSubmit={async (ev) => {
                          ev.preventDefault();
                          if (
                            await act.run(
                              `${B}/drills/${encodeURIComponent(id)}/complete`,
                              "POST",
                              {
                                passed,
                                minutesTaken: Number(taken),
                                findings: finds
                                  .split("\n")
                                  .map((x) => x.trim())
                                  .filter(Boolean),
                                reportRef: ref.trim(),
                              },
                              "Recorded.",
                            )
                          ) {
                            setDone("");
                            setTaken("");
                            setFinds("");
                            setRef("");
                          }
                        }}
                      >
                        <Check
                          label="The restore worked and the data was correct"
                          checked={passed}
                          onChange={setPassed}
                        />
                        <NumberField
                          label="How long it took"
                          value={taken}
                          onChange={setTaken}
                          min={0}
                          suffix="minutes"
                        />
                        <Field
                          label="What went wrong or could be better (one per line)"
                          area
                          rows={3}
                          value={finds}
                          onChange={setFinds}
                        />
                        <Field
                          label="Report reference"
                          value={ref}
                          onChange={setRef}
                          required
                          hint="A ticket or document number."
                        />
                        <button
                          className="btn-primary disabled:opacity-50"
                          disabled={act.busy || taken === "" || !ref.trim()}
                        >
                          Save result
                        </button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <SubHead
        title="Point-in-time recovery"
        hint="Lets us rewind the database to a moment, not just to the last backup."
      />
      <Cols>
        <Card title="Settings">
          <Loaded q={pit}>
            {() => (
              <div className="space-y-3">
                <KeyValue
                  items={[
                    { k: "Switched on", v: bool(p.configured) || bool(p.enabled) ? "Yes" : "No" },
                    { k: "Can rewind back to", v: p.window ? when(str(rec(p.window).from)) : "—" },
                    { k: "Last archive", v: p.lastArchivedAt ? ago(str(p.lastArchivedAt)) : "—" },
                  ]}
                />
                <Toggle label="Keep a rewind window" on={on} onChange={setOn} />
                <NumberField
                  label="Window"
                  value={win}
                  onChange={setWin}
                  min={1}
                  max={720}
                  suffix="hours"
                />
                <div className="flex flex-wrap gap-3">
                  <button
                    className="btn-primary disabled:opacity-50"
                    disabled={act.busy}
                    onClick={() =>
                      act.run(
                        `${B}/pitr`,
                        "POST",
                        { enabled: on, windowHours: Number(win) },
                        "Saved.",
                      )
                    }
                  >
                    Save
                  </button>
                  <button
                    className="btn-secondary disabled:opacity-50"
                    disabled={act.busy}
                    onClick={() =>
                      act.run(
                        `${B}/pitr/archived`,
                        "POST",
                        { archivedAt: new Date().toISOString() },
                        "Recorded that the log was archived just now.",
                      )
                    }
                  >
                    Log was just archived
                  </button>
                </div>
              </div>
            )}
          </Loaded>
        </Card>
        <Card title="Could we recover to this moment?">
          <div className="space-y-3">
            <Field label="Moment" type="datetime-local" value={target} onChange={setTarget} />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={can.busy}
              onClick={() =>
                can.call(`${B}/pitr/can-recover`, "POST", {
                  target: new Date(target).toISOString(),
                })
              }
            >
              Check
            </button>
            {can.err && (
              <p role="alert" className="text-sm text-red-700">
                {can.err}
              </p>
            )}
            {can.data && (
              <Banner tone={bool(first(c.canRecover, c.possible, c.ok)) ? "ok" : "danger"}>
                {bool(first(c.canRecover, c.possible, c.ok))
                  ? "Yes, that moment is inside the rewind window."
                  : str(first(c.reason, c.note), "No, that moment is outside the window.")}
              </Banner>
            )}
          </div>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- procedures and exercises ---------- */
type Step = { instruction: string; owner: string; maxMinutes: string };
function ProcTab() {
  const cov = useGet<unknown>(`${B}/procedures/coverage`);
  const ex = useGet<unknown>(`${B}/exercises`);
  const act = useAction(() => {
    cov.reload();
    ex.reload();
  });
  const view = useCall<Rec>();
  const detail = useCall<Rec>();
  const tick = useAction(() => detail.call(`${B}/exercises/${encodeURIComponent(open)}`));
  const [scenario, setScenario] = useState("");
  const [title, setTitle] = useState("");
  const [steps, setSteps] = useState<Step[]>([{ instruction: "", owner: "", maxMinutes: "15" }]);
  const [exScenario, setExScenario] = useState("");
  const [open, setOpen] = useState("");
  const [tol, setTol] = useState("0");
  const cr = asArr<Rec>(cov.data);
  const exRows = asArr<Rec>(ex.data);
  const total = steps.reduce((s, x) => s + (Number(x.maxMinutes) || 0), 0);
  const valid =
    scenario.trim() &&
    title.trim() &&
    steps.length > 0 &&
    steps.every((s) => s.instruction.trim() && s.owner.trim() && Number(s.maxMinutes) > 0);
  const setStep = (i: number, k: keyof Step, v: string) =>
    setSteps((a) => a.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const d = rec(detail.data);
  const ticks = asArr<Rec>(d, "ticks");
  return (
    <div className="space-y-4">
      <SubHead title="Which disasters have a written procedure?" />
      <Loaded q={cov}>
        {() =>
          cr.length === 0 ? (
            <Empty>No scenarios are listed yet.</Empty>
          ) : (
            <DataTable
              caption="Procedure coverage"
              rows={cr}
              rowKey={(r) => str(first(r.scenario, r.id))}
              columns={[
                { key: "s", head: "Scenario", cell: (r) => label(str(r.scenario)) },
                {
                  key: "st",
                  head: "State",
                  cell: (r) => (
                    <Dot
                      tone={bool(first(r.approved, r.covered)) ? "ok" : r.draft ? "warn" : "danger"}
                      text={
                        bool(first(r.approved, r.covered))
                          ? `Approved v${num(r.version)}`
                          : r.draft
                            ? "Draft waiting for approval"
                            : "Nothing written"
                      }
                    />
                  ),
                },
                {
                  key: "m",
                  head: "Total time",
                  align: "right",
                  cell: (r) => (r.totalMinutes ? mins(num(r.totalMinutes)) : "—"),
                },
                {
                  key: "v",
                  head: "",
                  cell: (r) =>
                    bool(first(r.approved, r.covered)) ? (
                      <button
                        type="button"
                        className="text-sm underline"
                        onClick={() =>
                          view.call(
                            `${B}/procedures/current/${encodeURIComponent(str(r.scenario))}`,
                          )
                        }
                      >
                        Read it
                      </button>
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
      {view.err && (
        <p role="alert" className="text-sm text-red-700">
          {view.err}
        </p>
      )}
      {view.data && (
        <Card title={`${str(rec(view.data).title)} (version ${num(rec(view.data).version)})`}>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {asArr<Rec>(rec(view.data).steps).map((s, i) => (
              <li key={i}>
                {str(s.instruction)}{" "}
                <span className="text-xs text-ink/60">
                  ({str(s.owner)}, up to {mins(num(s.maxMinutes))})
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <Fold title="Write a new procedure">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/procedures`,
                "POST",
                {
                  scenario: scenario.trim(),
                  title: title.trim(),
                  steps: steps.map((s) => ({
                    instruction: s.instruction.trim(),
                    owner: s.owner.trim(),
                    maxMinutes: Number(s.maxMinutes),
                  })),
                },
                "Saved as a draft. A second person must approve it.",
              )
            ) {
              setScenario("");
              setTitle("");
              setSteps([{ instruction: "", owner: "", maxMinutes: "15" }]);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Scenario"
              value={scenario}
              onChange={setScenario}
              required
              hint="For example database_loss."
            />
            <Field label="Title" value={title} onChange={setTitle} required />
          </div>
          {steps.map((s, i) => (
            <div
              key={i}
              className="grid gap-2 border border-line p-2 sm:grid-cols-[3fr_1.5fr_1fr_auto]"
            >
              <Field
                label={`Step ${i + 1}`}
                value={s.instruction}
                onChange={(v) => setStep(i, "instruction", v)}
              />
              <Field label="Who" value={s.owner} onChange={(v) => setStep(i, "owner", v)} />
              <NumberField
                label="Up to"
                value={s.maxMinutes}
                onChange={(v) => setStep(i, "maxMinutes", v)}
                min={1}
                suffix="min"
              />
              <button
                type="button"
                className="self-end text-sm underline disabled:opacity-40"
                disabled={steps.length === 1}
                onClick={() => setSteps((a) => a.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                setSteps((a) => [...a, { instruction: "", owner: "", maxMinutes: "15" }])
              }
            >
              Add a step
            </button>
            <span className="text-sm text-ink/70">Total: {mins(total)}</span>
          </div>
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !valid}>
            Save draft
          </button>
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title="Exercises" hint="A live walk-through of the plan, step by step, timed." />
      <Card title="Start an exercise">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/exercises`,
                "POST",
                { scenario: exScenario.trim(), kind: "exercise" },
                "Exercise started.",
              )
            )
              setExScenario("");
          }}
        >
          <Field label="Scenario" value={exScenario} onChange={setExScenario} required />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !exScenario.trim()}
          >
            Start
          </button>
        </form>
        <Hint>There must be an approved recovery plan to follow.</Hint>
      </Card>
      <Loaded q={ex}>
        {() =>
          exRows.length === 0 ? (
            <Empty>No exercises yet.</Empty>
          ) : (
            <DataTable
              caption="Exercises"
              rows={exRows}
              rowKey={(r) => str(r.id)}
              pageSize={6}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                { key: "s", head: "Scenario", cell: (r) => label(str(r.scenario)) },
                { key: "k", head: "Kind", cell: (r) => label(str(r.kind)) },
                { key: "st", head: "State", cell: (r) => <ToneBadge text={str(r.status)} /> },
                {
                  key: "m",
                  head: "Took",
                  cell: (r) => (r.minutesTaken ? mins(num(r.minutesTaken)) : "—"),
                },
                {
                  key: "at",
                  head: "Started",
                  cell: (r) => when(str(first(r.startedAt, r.createdAt))),
                  sort: (r) => str(first(r.startedAt, r.createdAt)),
                },
                {
                  key: "o",
                  head: "",
                  cell: (r) => (
                    <button
                      type="button"
                      className="text-sm underline"
                      onClick={() => {
                        setOpen(str(r.id));
                        detail.call(`${B}/exercises/${encodeURIComponent(str(r.id))}`);
                      }}
                    >
                      Open
                    </button>
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      {detail.err && (
        <p role="alert" className="text-sm text-red-700">
          {detail.err}
        </p>
      )}
      {open && detail.data && (
        <Card title={`Exercise: ${label(str(d.scenario))}`}>
          <Meter
            value={num(
              first(
                d.progressPct,
                ticks.length
                  ? Math.round((ticks.filter((t) => t.doneAt).length / ticks.length) * 100)
                  : 0,
              ),
            )}
            label="Progress"
          />
          <ul className="mt-3 divide-y divide-line text-sm">
            {ticks.map((t) => (
              <li
                key={str(t.key)}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  {str(first(t.instruction, t.key))}
                  {t.owner ? <span className="text-xs text-ink/60"> ({str(t.owner)})</span> : null}
                </span>
                {t.doneAt ? (
                  <Dot tone="ok" text={`Done ${when(str(t.doneAt))}`} />
                ) : str(d.status) === "open" ? (
                  <button
                    className="underline"
                    disabled={tick.busy}
                    onClick={() =>
                      tick.run(
                        `${B}/exercises/${encodeURIComponent(open)}/tick`,
                        "POST",
                        { key: str(t.key) },
                        "Ticked.",
                      )
                    }
                  >
                    Tick as done
                  </button>
                ) : (
                  <span className="text-xs text-ink/50">not done</span>
                )}
              </li>
            ))}
          </ul>
          <Notice msg={tick.msg} err={tick.err} />
          {str(d.status) === "open" && (
            <div className="mt-3">
              <TwoStep
                label="Close the exercise"
                sure="Yes, all steps are done"
                disabled={tick.busy}
                onYes={async () => {
                  if (
                    await tick.run(
                      `${B}/exercises/${encodeURIComponent(open)}/close`,
                      "POST",
                      undefined,
                      "Closed.",
                    )
                  )
                    ex.reload();
                }}
              />
            </div>
          )}
          {str(d.status) !== "open" && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <NumberField
                label="Allow a difference of"
                value={tol}
                onChange={setTol}
                min={0}
                max={100}
                suffix="%"
              />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={tick.busy}
                onClick={() =>
                  tick.run(
                    `${B}/exercises/${encodeURIComponent(open)}/reconcile`,
                    "POST",
                    { tolerancePct: Number(tol) },
                    "Compared the recovered data with the live counts.",
                  )
                }
              >
                Compare recovered data
              </button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ---------- alerts and dependencies ---------- */
function AlertsTab() {
  const routes = useGet<unknown>(`${B}/alert-routes`);
  const open = useGet<unknown>(`${B}/alerts`);
  const deps = useGet<unknown>(`${B}/dependencies`);
  const gaps = useGet<unknown>(`${B}/dependencies/gaps`);
  const act = useAction(() => {
    routes.reload();
    open.reload();
    deps.reload();
    gaps.reload();
  });
  const [r, setR] = useState({ severity: "critical", role: "ICT_ADMIN", level: "1", after: "30" });
  const [d, setD] = useState({
    name: "",
    kind: "service",
    vendor: "",
    impact: "",
    fallback: "",
    tier: "2",
  });
  const sr = (k: keyof typeof r) => (v: string) => setR((x) => ({ ...x, [k]: v }));
  const sd = (k: keyof typeof d) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const rr = asArr<Rec>(routes.data);
  const oa = asArr<Rec>(open.data);
  const dd = asArr<Rec>(deps.data);
  const gg = asArr<Rec>(gaps.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Open alerts" value={oa.length} tone={oa.length ? "danger" : "ok"} />
        <Figure label="Alert routes" value={rr.length} />
        <Figure label="Critical dependencies" value={dd.filter((x) => x.active !== false).length} />
        <Figure
          label="Without a fallback or owner"
          value={gg.length}
          tone={gg.length ? "warn" : "ok"}
        />
      </FigureRow>
      <Notice msg={act.msg} err={act.err} />
      <SubHead
        title="Open alerts"
        action={
          <TwoStep
            label="Escalate overdue alerts"
            sure="Yes, escalate"
            disabled={act.busy}
            onYes={() => act.run(`${B}/alerts/escalate`, "POST", undefined, "Escalated.")}
          />
        }
      />
      <Loaded q={open}>
        {() =>
          oa.length === 0 ? (
            <Empty>No open alerts.</Empty>
          ) : (
            <ul className="space-y-2">
              {oa.map((a) => (
                <li
                  key={str(a.id)}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      <ToneBadge text={str(a.severity)} /> {str(a.title)}
                    </p>
                    <p className="text-xs text-ink/60">
                      {str(a.detail)} · open since {when(str(a.openedAt))}
                    </p>
                  </div>
                  <TwoStep
                    label="Mark resolved"
                    sure="Yes, resolved"
                    disabled={act.busy}
                    onYes={() =>
                      act.run(
                        `${B}/alerts/${encodeURIComponent(str(a.id))}/resolve`,
                        "POST",
                        undefined,
                        "Resolved.",
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <SubHead title="Who is told, and when it goes higher" />
      <Card title="Add or change a route">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            await act.run(
              `${B}/alert-routes`,
              "POST",
              {
                severity: r.severity,
                role: r.role,
                level: Number(r.level),
                escalateAfterMinutes: Number(r.after),
              },
              "Route saved.",
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <Choose
              labelText="Severity"
              value={r.severity}
              onChange={sr("severity")}
              options={["info", "warning", "critical"].map((s) => ({ id: s, label: label(s) }))}
            />
            <Field label="Role told" value={r.role} onChange={sr("role")} required />
            <NumberField
              label="Level"
              value={r.level}
              onChange={sr("level")}
              min={1}
              max={5}
              hint="1 is told first."
            />
            <NumberField
              label="Go higher after"
              value={r.after}
              onChange={sr("after")}
              min={1}
              suffix="minutes"
            />
          </div>
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !r.role.trim()}>
            Save route
          </button>
        </form>
      </Card>
      <Loaded q={routes}>
        {() =>
          rr.length === 0 ? (
            <Empty>No routes. Nobody is told about backup alerts yet.</Empty>
          ) : (
            <DataTable
              caption="Alert routes"
              rows={rr}
              rowKey={(x) => str(x.id)}
              columns={[
                { key: "s", head: "Severity", cell: (x) => <ToneBadge text={str(x.severity)} /> },
                { key: "r", head: "Role", cell: (x) => label(str(x.role)) },
                { key: "l", head: "Level", align: "right", cell: (x) => num(x.level) },
                {
                  key: "e",
                  head: "Then higher after",
                  cell: (x) => mins(num(x.escalateAfterMinutes)),
                },
                {
                  key: "x",
                  head: "",
                  cell: (x) => (
                    <TwoStep
                      danger
                      label="Remove"
                      sure="Yes, remove"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/alert-routes/${encodeURIComponent(str(x.id))}/remove`,
                          "POST",
                          undefined,
                          "Removed.",
                        )
                      }
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      <SubHead title="What the college cannot run without" />
      {gg.length > 0 && (
        <Banner tone="warn" title="Dependencies that need attention">
          {gg.map((g) => str(first(g.name, g.dependency))).join(", ")}
        </Banner>
      )}
      <Fold title="Add a dependency">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/dependencies`,
                "POST",
                {
                  name: d.name.trim(),
                  kind: d.kind,
                  vendor: d.vendor || undefined,
                  impact: d.impact,
                  fallback: d.fallback,
                  tier: Number(d.tier),
                },
                "Saved.",
              )
            )
              setD({ name: "", kind: "service", vendor: "", impact: "", fallback: "", tier: "2" });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" value={d.name} onChange={sd("name")} required />
            <Choose
              labelText="Kind"
              value={d.kind}
              onChange={sd("kind")}
              options={["service", "vendor", "infrastructure", "data"].map((k) => ({
                id: k,
                label: label(k),
              }))}
            />
            <Field label="Provider" value={d.vendor} onChange={sd("vendor")} />
            <Choose
              labelText="Tier"
              value={d.tier}
              onChange={sd("tier")}
              options={[1, 2, 3].map((n) => ({ id: String(n), label: `Tier ${n}` }))}
            />
          </div>
          <Field
            label="What happens if it fails"
            area
            rows={2}
            value={d.impact}
            onChange={sd("impact")}
            required
          />
          <Field
            label="What we do instead"
            area
            rows={2}
            value={d.fallback}
            onChange={sd("fallback")}
            required
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !d.name.trim() || !d.impact.trim() || !d.fallback.trim()}
          >
            Save
          </button>
        </form>
      </Fold>
      <Loaded q={deps}>
        {() =>
          dd.length === 0 ? (
            <Empty>No dependencies listed.</Empty>
          ) : (
            <DataTable
              caption="Critical dependencies"
              rows={dd.filter((x) => x.active !== false)}
              rowKey={(x) => str(x.id)}
              columns={[
                { key: "n", head: "Name", cell: (x) => str(x.name) },
                { key: "t", head: "Tier", align: "right", cell: (x) => num(x.tier) },
                { key: "i", head: "If it fails", cell: (x) => str(x.impact) },
                { key: "f", head: "Fallback", cell: (x) => str(x.fallback) },
                {
                  key: "x",
                  head: "",
                  cell: (x) => (
                    <TwoStep
                      danger
                      label="Retire"
                      sure="Yes, retire"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/dependencies/${encodeURIComponent(str(x.id))}/retire`,
                          "POST",
                          undefined,
                          "Retired.",
                        )
                      }
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- continuity plan ---------- */
function PlanTab() {
  const [title, setTitle] = useState("Business continuity plan");
  const versions = useGet<unknown>(`${B}/continuity/versions?title=${encodeURIComponent(title)}`, [
    title,
  ]);
  const current = useGet<Rec>(`${B}/continuity/current?title=${encodeURIComponent(title)}`, [
    title,
  ]);
  const due = useGet<unknown>(`${B}/continuity/reviews-due`);
  const act = useAction(() => {
    versions.reload();
    current.reload();
    due.reload();
  });
  const diff = useCall<Rec>();
  const audit = useCall<Rec>();
  const [body, setBody] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [from, setFrom] = useState(toLocalInput(new Date(Date.now() - 90 * 86400000)).slice(0, 10));
  const [to, setTo] = useState(toLocalInput(new Date()).slice(0, 10));
  const vs = asArr<Rec>(versions.data);
  const c = rec(current.data);
  const dueRows = asArr<Rec>(due.data);
  const lines = asArr<Rec>(diff.data, "lines", "changes");
  const rep = rec(audit.data);
  return (
    <div className="space-y-4">
      <Field
        label="Document"
        value={title}
        onChange={setTitle}
        hint="Each title has its own list of versions."
      />
      {dueRows.length > 0 && (
        <Banner tone="warn" title="Documents due for review">
          {dueRows.map((x) => str(first(x.title, x.id))).join(", ")}
        </Banner>
      )}
      <Card title="The version in force">
        <Loaded q={current}>
          {() =>
            c.id ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  Version {num(c.version)} · approved {when(str(c.approvedAt))}
                </p>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap bg-cream p-3 text-sm">
                  {str(c.body)}
                </pre>
              </div>
            ) : (
              <Empty>No approved version of this document yet.</Empty>
            )
          }
        </Loaded>
      </Card>
      <Card title="Write a new version">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/continuity`,
                "POST",
                { title: title.trim(), body },
                "Saved as a draft. The principal or a second administrator must approve it.",
              )
            )
              setBody("");
          }}
        >
          <Field
            label="Text"
            area
            rows={8}
            value={body}
            onChange={setBody}
            required
            hint="Replace the text in full; the old version stays in the history."
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !body.trim() || !title.trim()}
          >
            Save draft
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead title="Versions" />
      <Loaded q={versions}>
        {() =>
          vs.length === 0 ? (
            <Empty>No versions yet.</Empty>
          ) : (
            <DataTable
              caption="Document versions"
              rows={vs}
              rowKey={(r) => str(r.id)}
              columns={[
                {
                  key: "v",
                  head: "Version",
                  align: "right",
                  cell: (r) => num(r.version),
                  sort: (r) => num(r.version),
                },
                { key: "s", head: "State", cell: (r) => <ToneBadge text={str(r.status)} /> },
                { key: "c", head: "Written", cell: (r) => when(str(r.createdAt)) },
                {
                  key: "x",
                  head: "",
                  cell: (r) =>
                    str(r.status) === "draft" ? (
                      <TwoStep
                        label="Approve"
                        sure="Yes, approve"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/continuity/${encodeURIComponent(str(r.id))}/approve`,
                            "POST",
                            undefined,
                            "Approved. It is now the version in force.",
                          )
                        }
                      />
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
      {vs.length >= 2 && (
        <Card title="Compare two versions">
          <div className="flex flex-wrap items-end gap-3">
            <Choose
              labelText="Older"
              value={a}
              onChange={setA}
              options={vs.map((v) => ({ id: str(v.id), label: `Version ${num(v.version)}` }))}
              none="Choose…"
            />
            <Choose
              labelText="Newer"
              value={b}
              onChange={setB}
              options={vs.map((v) => ({ id: str(v.id), label: `Version ${num(v.version)}` }))}
              none="Choose…"
            />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={!a || !b || diff.busy}
              onClick={() =>
                diff.call(
                  `${B}/continuity/diff?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
                )
              }
            >
              Compare
            </button>
          </div>
          {diff.err && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {diff.err}
            </p>
          )}
          {lines.length > 0 && (
            <pre className="mt-3 max-h-64 overflow-auto bg-cream p-2 text-xs">
              {lines
                .map(
                  (l) =>
                    `${str(first(l.type, l.kind, " ")) === "added" ? "+ " : str(first(l.type, l.kind)) === "removed" ? "- " : "  "}${str(first(l.text, l.line))}`,
                )
                .join("\n")}
            </pre>
          )}
        </Card>
      )}
      <Card title="Make a recovery audit report">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            await audit.call(`${B}/audit-report`, "POST", {
              from: new Date(from).toISOString(),
              to: new Date(`${to}T23:59:59`).toISOString(),
            });
          }}
        >
          <Field label="From" type="date" value={from} onChange={setFrom} required />
          <Field label="To" type="date" value={to} onChange={setTo} required />
          <button className="btn-primary disabled:opacity-50" disabled={audit.busy}>
            Make report
          </button>
        </form>
        {audit.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {audit.err}
          </p>
        )}
        {audit.data && (
          <div className="mt-3">
            <KeyValue
              items={Object.entries(rep)
                .filter(([, v]) => typeof v !== "object")
                .map(([k, v]) => ({ k: label(k), v: String(v) }))}
            />
          </div>
        )}
      </Card>
      <Steps
        items={[
          { id: "1", title: "Write the new version", state: "done" },
          { id: "2", title: "A second person reads and approves it", state: "current" },
          { id: "3", title: "It becomes the version in force", state: "locked" },
        ]}
      />
    </div>
  );
}

export default function AdminContinuityDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.continuity.tab", "ready");
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Continuity desk"
        intro="Know the college can recover: backup jobs and their health, how old the newest backups are, restore drills, written procedures, exercises, alerts and the business continuity plan."
      />
      <div className="mt-4">
        <PortalSection title="Backups and recovery">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Continuity desk sections" />
          <TabPanel id={tab}>
            {tab === "ready" && <ReadyTab go={setTab} />}
            {tab === "jobs" && <JobsTab />}
            {tab === "runs" && <RunsTab />}
            {tab === "targets" && <TargetsTab />}
            {tab === "drills" && <DrillsTab />}
            {tab === "proc" && <ProcTab />}
            {tab === "alerts" && <AlertsTab />}
            {tab === "plan" && <PlanTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
