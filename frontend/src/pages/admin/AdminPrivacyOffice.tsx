// A58 PRV — the data protection office: a health summary, the deletion request queue, the incident register and breach escalation, what each form collects and the data inventory,
// retention rules and secure archives, the processing register, privacy reviews of new features, guardian and examiner access, privacy training, AI disclosures and audit reports.
// Real routes (under /registry-prv38): GET /deletion/queue, POST /deletion/:id/decide|/deletion/:id/execute, GET|POST /incidents, GET /incidents-overdue, POST /incidents/:id/note|/move|/escalate,
// GET /notices-unmapped, POST /notices, GET /inventory, POST /inventory/review, GET /inventory.csv, GET /processors/gaps, POST /retention/seed|/retention/run, GET /retention/status,
// GET|POST /archives, POST /archives/:id/open, GET /archives/:id/verify, GET|POST /processing, POST /processing/:id/review, GET /feature-reviews/pending|/feature-reviews/coverage,
// POST /feature-reviews|/feature-reviews/:id/decide|/feature-reviews/:id/reopen, POST /guardians|/guardians/:id/verify|/guardians/:id/revoke, GET|POST /examiner-restrictions, POST /examiner-restrictions/:id/revoke,
// POST /training, GET /training/compliance, POST /training/remind, POST /ai, GET|POST /chat-retention, POST /chat-retention/sweep, GET|POST /audit-reports, GET /audit-reports/:id.
// The server decides who may act. Replaces generated forms for PRV002–PRV030 on the staff side.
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
  SearchBox,
  SubHead,
  TwoStep,
  plural,
  useCall,
  useFilter,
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
  StackedBar,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  downloadFrom,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import {
  ChipGroup,
  Choose,
  Dot,
  Explain,
  PersonPicker,
  Timeline,
  andList,
  listText,
  nameOf,
  useDirectory,
  type Person,
} from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-prv38";
const TABS = [
  { id: "health", label: "Health summary" },
  { id: "deletion", label: "Deletion requests" },
  { id: "incidents", label: "Incidents" },
  { id: "notices", label: "Notices and inventory" },
  { id: "retention", label: "Retention and archives" },
  { id: "register", label: "Processing register" },
  { id: "features", label: "Feature reviews" },
  { id: "access", label: "Guardians and examiners" },
  { id: "training", label: "Training and AI" },
  { id: "reports", label: "Audit reports" },
];
type Dir = { people: Person[]; ok: boolean | null };

/* ---------- health summary ---------- */
function HealthTab({ go }: { go: (t: string) => void }) {
  const inv = useGet<Rec>(`${B}/inventory`);
  const tr = useGet<Rec>(`${B}/training/compliance`);
  const gaps = useGet<unknown>(`${B}/processors/gaps`);
  const del = useGet<unknown>(`${B}/deletion/queue`);
  const over = useGet<unknown>(`${B}/incidents-overdue`);
  const cov = useGet<Rec>(`${B}/feature-reviews/coverage`);
  const unm = useGet<unknown>(`${B}/notices-unmapped`);
  const c = rec(rec(inv.data).coverage);
  const models = asArr<Rec>(inv.data, "models");
  const stale = models.reduce((s, m) => s + num(m.unreviewed), 0);
  const fields = num(
    c.fields,
    models.reduce((s, m) => s + num(m.fields), 0),
  );
  const reviewedPct = fields ? Math.round(((fields - stale) / fields) * 100) : 0;
  const t = rec(tr.data);
  const gapRows = asArr<Rec>(gaps.data);
  const queue = asArr<Rec>(del.data);
  const lateDeletes = queue.filter((r) => num(r.daysLeft) < 0).length;
  const overdue = asArr<Rec>(over.data);
  const f = rec(cov.data);
  const unmapped = asArr<string>(unm.data);
  const items = [
    {
      id: "inv",
      t: "Data inventory reviewed",
      v: `${reviewedPct}%`,
      ok: reviewedPct >= 90,
      tab: "notices",
      note: `${stale} fields need review`,
    },
    {
      id: "tr",
      t: "Staff privacy training",
      v: `${num(t.completionPercent, 0)}%`,
      ok: num(t.completionPercent) >= 90,
      tab: "training",
      note: `${num(t.overdueCount)} people overdue`,
    },
    {
      id: "gaps",
      t: "Handlers with an agreement",
      v: gapRows.length ? `${gapRows.length} missing` : "All set",
      ok: gapRows.length === 0,
      tab: "register",
      note: "Outside organisations without a valid agreement",
    },
    {
      id: "del",
      t: "Deletion requests on time",
      v: lateDeletes ? `${lateDeletes} late` : `${queue.length} open`,
      ok: lateDeletes === 0,
      tab: "deletion",
      note: "Requests past their deadline",
    },
    {
      id: "inc",
      t: "Incidents past a deadline",
      v: String(overdue.length),
      ok: overdue.length === 0,
      tab: "incidents",
      note: "Regulator deadlines at risk",
    },
    {
      id: "feat",
      t: "New features reviewed",
      v: String(num(f.approved)),
      ok: asArr(f.personalDataWithoutApproval).length === 0,
      tab: "features",
      note: `${asArr(f.personalDataWithoutApproval).length} handle personal data without approval`,
    },
    {
      id: "unm",
      t: "Form fields without a notice",
      v: String(unmapped.length),
      ok: unmapped.length === 0,
      tab: "notices",
      note: "People are not told why these are collected",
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
          label="Open deletion requests"
          value={queue.length}
          tone={lateDeletes ? "danger" : undefined}
        />
        <Figure
          label="Incidents past a deadline"
          value={overdue.length}
          tone={overdue.length ? "danger" : "ok"}
        />
        <Figure label="Fields in the inventory" value={fields} />
      </FigureRow>
      <Meter
        value={ok}
        max={items.length}
        label="Privacy health"
        tone={ok === items.length ? "ok" : ok >= 4 ? "warn" : "danger"}
      />
      <Card title="Where to look next">
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <div>
                <Dot tone={i.ok ? "ok" : "warn"} text={`${i.t}: ${i.v}`} />
                <p className="ml-4 text-xs text-ink/60">{i.note}</p>
              </div>
              {!i.ok && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => go(i.tab)}
                >
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/* ---------- deletion ---------- */
function DeletionTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/deletion/queue`);
  const act = useAction(() => q.reload());
  const run = useCall<Rec>();
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(q.data);
  const f = useFilter(rows, (r) => `${nameOf(dir.people, str(r.userId))} ${str(r.reason)}`);
  const late = rows.filter((r) => num(r.daysLeft) < 0).length;
  const waiting = rows.filter((r) => str(r.status) === "requested").length;
  const approved = rows.filter((r) => str(r.status) === "approved").length;
  const result = rec(run.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Waiting for a decision" value={waiting} tone={waiting ? "warn" : "ok"} />
        <Figure label="Approved, not yet carried out" value={approved} />
        <Figure label="Past the deadline" value={late} tone={late ? "danger" : "ok"} />
      </FigureRow>
      <SubHead
        title="Deletion requests"
        action={<SearchBox label="Find a request" value={f.query} onChange={f.setQuery} />}
      />
      <Notice msg={act.msg} err={act.err || run.err} />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No requests are waiting.</Empty>
          ) : (
            <ul className="space-y-3">
              {f.shown.map((r) => {
                const id = str(r.id);
                const left = num(r.daysLeft);
                const status = str(r.status);
                const scopes = asArr<Rec>(r.scopes);
                const n = note[id] ?? "";
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{nameOf(dir.people, str(r.userId))}</p>
                      <span className="flex items-center gap-3">
                        <ToneBadge text={status} />
                        <Dot
                          tone={left < 0 ? "danger" : left <= 5 ? "warn" : "ok"}
                          text={left < 0 ? `${-left} days late` : `${plural(left, "day")} left`}
                        />
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink/60">Asked {when(str(r.createdAt))}</p>
                    <p className="mt-1">{str(r.reason)}</p>
                    <ul className="mt-2 list-disc pl-5 text-xs text-ink/75">
                      {scopes.map((s) => (
                        <li key={str(s.scope)}>
                          {label(str(s.scope))}:{" "}
                          {bool(s.willBeDeleted) ? "will be deleted" : "kept or reviewed"} —{" "}
                          {str(s.note)}
                        </li>
                      ))}
                    </ul>
                    {status === "requested" && (
                      <div className="mt-3 space-y-2">
                        <Field
                          label="Note (required to reject)"
                          value={n}
                          onChange={(v) => setNote((x) => ({ ...x, [id]: v }))}
                          max={500}
                          hint="At least 10 characters when rejecting."
                        />
                        <div className="flex flex-wrap gap-4">
                          <TwoStep
                            label="Approve"
                            sure="Yes, approve"
                            disabled={act.busy}
                            onYes={() =>
                              act.run(
                                `${B}/deletion/${encodeURIComponent(id)}/decide`,
                                "POST",
                                { approve: true, note: n },
                                "Approved.",
                              )
                            }
                          />
                          <TwoStep
                            danger
                            label="Reject"
                            sure="Yes, reject"
                            disabled={act.busy || n.trim().length < 10}
                            onYes={() =>
                              act.run(
                                `${B}/deletion/${encodeURIComponent(id)}/decide`,
                                "POST",
                                { approve: false, note: n },
                                "Rejected.",
                              )
                            }
                          />
                        </div>
                      </div>
                    )}
                    {status === "approved" && (
                      <div className="mt-3">
                        <Banner tone="warn">
                          Carrying it out deletes data for good. Records under a legal hold are
                          never touched.
                        </Banner>
                        <div className="mt-2">
                          <TwoStep
                            danger
                            label="Carry out the deletion"
                            sure="Yes, delete"
                            disabled={run.busy}
                            onYes={async () => {
                              const out = await run.call(
                                `${B}/deletion/${encodeURIComponent(id)}/execute`,
                                "POST",
                              );
                              if (out) q.reload();
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      {asArr<Rec>(result, "result", "results", "outcomes").length > 0 && (
        <Card title="What was done" tone="ok">
          <DataTable
            caption="Deletion outcome"
            rows={asArr<Rec>(result, "result", "results", "outcomes")}
            rowKey={(r) => str(r.scope)}
            columns={[
              { key: "s", head: "Kind of data", cell: (r) => label(str(r.scope)) },
              { key: "o", head: "Outcome", cell: (r) => label(str(r.outcome)) },
              { key: "c", head: "Records", align: "right", cell: (r) => num(r.count) },
            ]}
          />
        </Card>
      )}
    </div>
  );
}

/* ---------- incidents ---------- */
const SEVERITY = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "critical", label: "Critical" },
];
const DATA_KINDS = [
  { id: "contact", label: "Contact details" },
  { id: "grades", label: "Grades" },
  { id: "finance", label: "Fees and payments" },
  { id: "identity", label: "ID numbers" },
  { id: "health", label: "Health or counselling" },
  { id: "credentials", label: "Passwords" },
];
const NEXT: Record<string, string[]> = {
  open: ["contained", "closed"],
  contained: ["closed", "open"],
  closed: [],
};

function IncidentCard({
  r,
  act,
  onDone,
}: {
  r: Rec;
  act: ReturnType<typeof useAction>;
  onDone: () => void;
}) {
  const id = str(r.id);
  const status = str(r.status);
  const [note, setNote] = useState("");
  const [special, setSpecial] = useState(false);
  const tl = asArr<Rec>(r.timeline);
  const deadline = r.regulatorDeadline ? inDays(str(r.regulatorDeadline)) : null;
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{str(r.title)}</p>
        <span className="flex items-center gap-2">
          <ToneBadge text={str(r.severity)} />
          <ToneBadge text={status} />
        </span>
      </div>
      <p className="mt-1 text-xs text-ink/60">
        Found {when(str(r.discoveredAt))} · {plural(num(r.affectedCount), "person", "people")}{" "}
        affected
        {deadline !== null && ` · regulator deadline in ${deadline} days`}
      </p>
      <Fold title="Details and actions">
        <div className="space-y-3">
          <p>{str(r.description)}</p>
          {str(r.containment) && <p className="text-xs">Containment: {str(r.containment)}</p>}
          <KeyValue
            items={[
              { k: "Data involved", v: listText(r.dataCategories) || "—" },
              { k: "Escalated", v: r.escalatedAt ? when(str(r.escalatedAt)) : "Not yet" },
            ]}
          />
          <Timeline
            items={tl.map((e, i) => ({
              id: String(i),
              at: str(first(e.at, e.createdAt)),
              title: label(first(e.kind, e.type, e.to, "note")),
              note: str(first(e.text, e.note)),
            }))}
            empty="No timeline entries."
          />
          <Field
            label="Add a note or reason"
            area
            rows={2}
            value={note}
            onChange={setNote}
            max={1000}
          />
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || note.trim().length < 3}
              onClick={async () => {
                if (
                  await act.run(
                    `${B}/incidents/${encodeURIComponent(id)}/note`,
                    "POST",
                    { text: note },
                    "Note added.",
                  )
                ) {
                  setNote("");
                  onDone();
                }
              }}
            >
              Add note
            </button>
            {(NEXT[status] ?? []).map((to) => (
              <TwoStep
                key={to}
                label={`Mark ${to}`}
                sure={`Yes, mark ${to}`}
                disabled={act.busy}
                onYes={async () => {
                  if (
                    await act.run(
                      `${B}/incidents/${encodeURIComponent(id)}/move`,
                      "POST",
                      { to, text: note },
                      `Marked ${to}.`,
                    )
                  )
                    onDone();
                }}
              />
            ))}
          </div>
          {!r.escalatedAt && status !== "closed" && (
            <div className="space-y-2 border-t border-line pt-3">
              <Check
                label="Involves sensitive data (health, counselling, children)"
                checked={special}
                onChange={setSpecial}
              />
              <TwoStep
                danger
                label="Escalate to the regulator process"
                sure="Yes, escalate"
                disabled={act.busy}
                onYes={async () => {
                  if (
                    await act.run(
                      `${B}/incidents/${encodeURIComponent(id)}/escalate`,
                      "POST",
                      { specialCategory: special },
                      "Escalated. The deadline clock has started.",
                    )
                  )
                    onDone();
                }}
              />
            </div>
          )}
        </div>
      </Fold>
    </li>
  );
}

function IncidentsTab() {
  const [status, setStatus] = useState("");
  const q = useGet<unknown>(`${B}/incidents${status ? `?status=${status}` : ""}`, [status]);
  const over = useGet<unknown>(`${B}/incidents-overdue`);
  const act = useAction(() => {
    q.reload();
    over.reload();
  });
  const [t, setT] = useState("");
  const [sev, setSev] = useState("medium");
  const [desc, setDesc] = useState("");
  const [found, setFound] = useState(new Date().toISOString().slice(0, 16));
  const [count, setCount] = useState("0");
  const [kinds, setKinds] = useState<string[]>([]);
  const [contain, setContain] = useState("");
  const rows = asArr<Rec>(q.data);
  const late = asArr<Rec>(over.data);
  return (
    <div className="space-y-4">
      {late.length > 0 && (
        <Banner
          tone="danger"
          title={`${plural(late.length, "incident")} past or close to a regulator deadline`}
        >
          {late.map((l) => first(l.title, l.id)).join(", ")}
        </Banner>
      )}
      <FigureRow>
        <Figure
          label="Open"
          value={rows.filter((r) => str(r.status) === "open").length}
          tone="warn"
        />
        <Figure
          label="Contained"
          value={rows.filter((r) => str(r.status) === "contained").length}
        />
        <Figure
          label="Closed"
          value={rows.filter((r) => str(r.status) === "closed").length}
          tone="ok"
        />
        <Figure
          label="People affected"
          value={rows.reduce((s, r) => s + num(r.affectedCount), 0)}
        />
      </FigureRow>
      <Fold title="Report a new incident">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/incidents`,
                "POST",
                {
                  title: t,
                  severity: sev,
                  description: desc,
                  discoveredAt: new Date(found).toISOString(),
                  affectedCount: Number(count) || 0,
                  dataCategories: kinds,
                  containment: contain || undefined,
                },
                "Incident recorded.",
              )
            ) {
              setT("");
              setDesc("");
              setKinds([]);
              setContain("");
            }
          }}
        >
          <Field label="Title" value={t} onChange={setT} max={150} required />
          <Choose labelText="How serious" value={sev} onChange={setSev} options={SEVERITY} />
          <Field
            label="What happened"
            area
            rows={4}
            value={desc}
            onChange={setDesc}
            max={2000}
            required
            hint="At least a sentence or two."
          />
          <Field
            label="When it was found"
            type="datetime-local"
            value={found}
            onChange={setFound}
            required
          />
          <NumberField label="People affected" value={count} onChange={setCount} min={0} />
          <ChipGroup
            labelText="Data involved"
            options={DATA_KINDS}
            value={kinds}
            onChange={setKinds}
          />
          <Field
            label="What has been done to contain it"
            area
            rows={2}
            value={contain}
            onChange={setContain}
            max={1000}
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || t.trim().length < 5 || desc.trim().length < 20}
          >
            Record incident
          </button>
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err} />
      <div className="flex flex-wrap items-center gap-3">
        <Choose
          labelText="Show"
          value={status}
          onChange={setStatus}
          none="All incidents"
          options={[
            { id: "open", label: "Open" },
            { id: "contained", label: "Contained" },
            { id: "closed", label: "Closed" },
          ]}
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No incidents recorded.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <IncidentCard key={str(r.id)} r={r} act={act} onDone={() => q.reload()} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- notices and inventory ---------- */
function NoticesTab() {
  const unm = useGet<unknown>(`${B}/notices-unmapped`);
  const inv = useGet<Rec>(`${B}/inventory`);
  const save = useAction(() => unm.reload());
  const rev = useAction(() => inv.reload());
  const [formKey, setFormKey] = useState("");
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [publish, setPublish] = useState(true);
  const [model, setModel] = useState("");
  const fields = asArr<string>(unm.data);
  const g = useFilter(fields, (x) => x);
  const models = asArr<Rec>(inv.data, "models");
  const mf = useFilter(models, (m) => str(m.model));
  const cov = rec(rec(inv.data).coverage);
  const sensitive = asArr<string>(rec(inv.data).sensitiveFields);
  const grouped = new Map<string, string[]>();
  for (const x of g.shown) {
    const [m] = x.split(".");
    grouped.set(m, [...(grouped.get(m) ?? []), x]);
  }
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Fields documented" value={num(cov.fields)} />
        <Figure label="Models" value={num(cov.models)} />
        <Figure
          label="Sensitive fields"
          value={sensitive.length}
          tone={sensitive.length ? "warn" : "ok"}
        />
        <Figure
          label="Without a notice"
          value={fields.length}
          tone={fields.length ? "warn" : "ok"}
        />
      </FigureRow>
      <Cols>
        <Card title="Write a privacy notice">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await save.run(
                  `${B}/notices`,
                  "POST",
                  { formKey, title, fields: picked, publish },
                  "Notice saved.",
                )
              ) {
                setFormKey("");
                setTitle("");
                setPicked([]);
              }
            }}
          >
            <Field
              label="Form key"
              value={formKey}
              onChange={setFormKey}
              max={50}
              required
              hint="Lowercase, for example application.form."
            />
            <Field label="Title people see" value={title} onChange={setTitle} max={120} required />
            <p className="text-sm">
              <span className="font-medium">{plural(picked.length, "field")} chosen.</span> Tick
              fields in the list on the right.
            </p>
            <Toggle label="Publish now" on={publish} onChange={setPublish} />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={save.busy || !formKey || title.trim().length < 3 || picked.length === 0}
            >
              Save notice
            </button>
            <Notice msg={save.msg} err={save.err} />
          </form>
        </Card>
        <Card title="Fields nobody has told people about yet">
          <SearchBox label="Find a field" value={g.query} onChange={g.setQuery} />
          <div className="mt-2 max-h-80 space-y-3 overflow-auto">
            {grouped.size === 0 && <Hint>Every documented field is covered by a notice.</Hint>}
            {[...grouped.entries()].map(([m, xs]) => (
              <fieldset key={m}>
                <legend className="text-xs font-medium uppercase tracking-wide text-ink/60">
                  {m}
                </legend>
                {xs.map((x) => (
                  <Check
                    key={x}
                    label={x.split(".")[1] ?? x}
                    checked={picked.includes(x)}
                    onChange={(v) => setPicked((p) => (v ? [...p, x] : p.filter((y) => y !== x)))}
                  />
                ))}
              </fieldset>
            ))}
          </div>
        </Card>
      </Cols>
      <SubHead
        title="Data inventory by area"
        hint="Fields not reviewed in the last year need a look."
        action={
          <button
            type="button"
            className="btn-secondary"
            onClick={() => downloadFrom(`${B}/inventory.csv`, "data-inventory.csv")}
          >
            Download as CSV
          </button>
        }
      />
      <SearchBox label="Find a model" value={mf.query} onChange={mf.setQuery} />
      <Notice msg={rev.msg} err={rev.err} />
      <Loaded q={inv}>
        {() => (
          <DataTable
            caption="Data inventory by area"
            rows={mf.shown}
            rowKey={(r) => str(r.model)}
            pageSize={12}
            initialSort={{ key: "un", dir: -1 }}
            columns={[
              { key: "m", head: "Model", cell: (r) => str(r.model), sort: (r) => str(r.model) },
              {
                key: "f",
                head: "Fields",
                align: "right",
                cell: (r) => num(r.fields),
                sort: (r) => num(r.fields),
              },
              {
                key: "un",
                head: "Need review",
                align: "right",
                cell: (r) => (
                  <span className={num(r.unreviewed) ? "font-medium text-red-700" : ""}>
                    {num(r.unreviewed)}
                  </span>
                ),
                sort: (r) => num(r.unreviewed),
              },
              {
                key: "c",
                head: "Kinds of data",
                cell: (r) =>
                  Object.entries(rec(r.classes))
                    .map(([k, v]) => `${label(k)} ${num(v)}`)
                    .join(", "),
              },
              {
                key: "a",
                head: "",
                cell: (r) => (
                  <TwoStep
                    label="Mark reviewed"
                    sure="Yes, reviewed"
                    disabled={rev.busy}
                    onYes={() => {
                      setModel(str(r.model));
                      return rev.run(
                        `${B}/inventory/review`,
                        "POST",
                        { model: str(r.model) },
                        `${str(r.model)} marked reviewed.`,
                      );
                    }}
                  />
                ),
              },
            ]}
          />
        )}
      </Loaded>
      {model && <Hint>Last marked: {model}</Hint>}
      {sensitive.length > 0 && (
        <Fold title={`Sensitive fields (${sensitive.length})`}>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {sensitive.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

/* ---------- retention and archives ---------- */
function RetentionTab() {
  const st = useGet<unknown>(`${B}/retention/status`);
  const chat = useGet<Rec>(`${B}/chat-retention`);
  const arch = useGet<unknown>(`${B}/archives`);
  const seed = useAction(() => st.reload());
  const run = useCall<Rec>();
  const sweep = useCall<Rec>();
  const days = useAction(() => chat.reload());
  const add = useAction(() => arch.reload());
  const open = useCall<Rec>();
  const verify = useCall<Rec>();
  const [chatDays, setChatDays] = useState("");
  const [cls, setCls] = useState("");
  const [rid, setRid] = useState("");
  const [years, setYears] = useState("7");
  const [why, setWhy] = useState<Record<string, string>>({});
  const rules = asArr<Rec>(st.data, "rules");
  const c = rec(chat.data);
  const archives = asArr<Rec>(arch.data);
  const preview = rec(run.data);
  return (
    <div className="space-y-4">
      <Explain title="How retention works">
        Each kind of record has a rule: how long to keep it and what to do after (delete, anonymise
        or review). Rules start switched off. Run a preview first; nothing is deleted until you run
        it for real.
      </Explain>
      <SubHead
        title="Retention rules"
        action={
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={seed.busy}
            onClick={() =>
              seed.run(`${B}/retention/seed`, "POST", undefined, "Standard rules loaded.")
            }
          >
            Load the standard rules
          </button>
        }
      />
      <Notice msg={seed.msg} err={seed.err} />
      <Loaded q={st}>
        {() =>
          rules.length === 0 ? (
            <Empty>No rules yet. Load the standard rules to begin.</Empty>
          ) : (
            <DataTable
              caption="Retention rules"
              rows={rules}
              rowKey={(r) => str(r.recordClass)}
              columns={[
                {
                  key: "c",
                  head: "Records",
                  cell: (r) => label(str(r.recordClass)),
                  sort: (r) => str(r.recordClass),
                },
                {
                  key: "d",
                  head: "Keep for",
                  align: "right",
                  cell: (r) => `${Math.round((num(r.retainDays) / 365) * 10) / 10} years`,
                  sort: (r) => num(r.retainDays),
                },
                { key: "a", head: "Then", cell: (r) => label(str(r.action)) },
                {
                  key: "e",
                  head: "State",
                  cell: (r) => (
                    <Dot
                      tone={bool(r.held) ? "warn" : bool(r.enabled) ? "ok" : "neutral"}
                      text={bool(r.held) ? "Legal hold" : bool(r.enabled) ? "On" : "Off"}
                    />
                  ),
                },
                {
                  key: "due",
                  head: "Due now",
                  align: "right",
                  cell: (r) =>
                    r.dueNow === null || r.dueNow === undefined ? "manual" : num(r.dueNow),
                  sort: (r) => num(r.dueNow, -1),
                },
                {
                  key: "l",
                  head: "Last run",
                  cell: (r) =>
                    r.lastRunAt ? `${when(str(r.lastRunAt))} (${num(r.lastRunCount)})` : "never",
                },
              ]}
            />
          )
        }
      </Loaded>
      <Card title="Apply the rules">
        <div className="flex flex-wrap items-center gap-4">
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={run.busy}
            onClick={() => run.call(`${B}/retention/run`, "POST", { dryRun: true })}
          >
            Preview only
          </button>
          <TwoStep
            danger
            label="Run for real"
            sure="Yes, delete what is due"
            disabled={run.busy}
            onYes={async () => {
              const out = await run.call(`${B}/retention/run`, "POST", { dryRun: false });
              if (out) st.reload();
            }}
          />
        </div>
        {run.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {run.err}
          </p>
        )}
        {run.data && (
          <div className="mt-3">
            <Banner
              tone={bool(preview.dryRun) ? "neutral" : "ok"}
              title={bool(preview.dryRun) ? "Preview, nothing was changed" : "Done"}
            >
              {JSON.stringify(preview).length < 400 ? (
                <KeyValue
                  items={Object.entries(preview)
                    .filter(([, v]) => typeof v !== "object")
                    .map(([k, v]) => ({ k: label(k), v: String(v) }))}
                />
              ) : (
                "See the table above for the new counts."
              )}
            </Banner>
          </div>
        )}
      </Card>
      <SubHead title="Support chat history" />
      <Loaded q={chat}>
        {() => (
          <Cols>
            <Card title="How long chats are kept">
              <KeyValue
                items={[
                  { k: "Kept for", v: `${num(c.inDays)} days` },
                  { k: "Messages stored", v: num(c.messages) },
                  { k: "Due for removal", v: num(c.dueForRemoval) },
                  { k: "Oldest message", v: c.oldestMessage ? when(str(c.oldestMessage)) : "—" },
                ]}
              />
              <form
                className="mt-3 flex flex-wrap items-end gap-3"
                onSubmit={async (ev) => {
                  ev.preventDefault();
                  if (
                    await days.run(
                      `${B}/chat-retention`,
                      "POST",
                      { days: Number(chatDays) },
                      "Saved.",
                    )
                  )
                    setChatDays("");
                }}
              >
                <NumberField
                  label="Keep for"
                  value={chatDays}
                  onChange={setChatDays}
                  min={1}
                  max={730}
                  suffix="days"
                />
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={days.busy || !chatDays}
                >
                  Save
                </button>
              </form>
              <Notice msg={days.msg} err={days.err} />
            </Card>
            <Card title="Remove old chats">
              <div className="flex flex-wrap gap-4">
                <button
                  className="btn-secondary disabled:opacity-50"
                  disabled={sweep.busy}
                  onClick={() => sweep.call(`${B}/chat-retention/sweep`, "POST", { dryRun: true })}
                >
                  Preview
                </button>
                <TwoStep
                  danger
                  label="Remove them now"
                  sure="Yes, remove"
                  disabled={sweep.busy}
                  onYes={async () => {
                    const out = await sweep.call(`${B}/chat-retention/sweep`, "POST", {
                      dryRun: false,
                    });
                    if (out) chat.reload();
                  }}
                />
              </div>
              {sweep.data && (
                <p className="mt-2 text-sm" role="status">
                  {bool(rec(sweep.data).held)
                    ? "Chats are under a legal hold, nothing was removed."
                    : `${bool(rec(sweep.data).dryRun) ? "Would remove" : "Removed"} ${num(rec(sweep.data).deleted, num(rec(sweep.data).wouldDelete))} messages.`}
                </p>
              )}
              {sweep.err && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {sweep.err}
                </p>
              )}
            </Card>
          </Cols>
        )}
      </Loaded>
      <SubHead
        title="Secure archives"
        hint="Sealed copies of records that must be kept. Opening one is logged with your reason."
      />
      <Card title="Archive a record">
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await add.run(
                `${B}/archives`,
                "POST",
                { recordClass: cls, recordId: rid, retainYears: Number(years) },
                "Archived.",
              )
            ) {
              setCls("");
              setRid("");
            }
          }}
        >
          <Field
            label="Kind of record"
            value={cls}
            onChange={setCls}
            required
            hint="For example student_record."
          />
          <Field label="Record id" value={rid} onChange={setRid} required />
          <NumberField
            label="Keep for"
            value={years}
            onChange={setYears}
            min={1}
            max={50}
            suffix="years"
          />
          <div className="sm:col-span-3">
            <button className="btn-primary disabled:opacity-50" disabled={add.busy || !cls || !rid}>
              Archive
            </button>
            <Notice msg={add.msg} err={add.err} />
          </div>
        </form>
      </Card>
      <Loaded q={arch}>
        {() =>
          archives.length === 0 ? (
            <Empty>No archives yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {archives.map((a) => {
                const id = str(a.id);
                const vr = rec(verify.data);
                const op = rec(open.data);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <p className="font-medium">
                      {label(str(a.recordClass))} · {str(a.recordId)}
                    </p>
                    <p className="text-xs text-ink/60">
                      Archived {when(str(a.archivedAt))} · keep until {when(str(a.purgeAfter))}
                    </p>
                    <div className="mt-2 flex flex-wrap items-end gap-3">
                      <button
                        className="btn-secondary"
                        disabled={verify.busy}
                        onClick={() =>
                          verify.call(`${B}/archives/${encodeURIComponent(id)}/verify`)
                        }
                      >
                        Check it is intact
                      </button>
                      <div className="min-w-[14rem] flex-1">
                        <Field
                          label="Reason for opening"
                          value={why[id] ?? ""}
                          onChange={(v) => setWhy((w) => ({ ...w, [id]: v }))}
                          max={200}
                        />
                      </div>
                      <button
                        className="btn-secondary disabled:opacity-50"
                        disabled={open.busy || (why[id] ?? "").trim().length < 5}
                        onClick={() =>
                          open.call(`${B}/archives/${encodeURIComponent(id)}/open`, "POST", {
                            reason: why[id],
                          })
                        }
                      >
                        Open it
                      </button>
                    </div>
                    {vr.id === id && (
                      <p role="status" className="mt-2 text-xs">
                        {bool(vr.intact)
                          ? "Intact: the sealed copy matches its fingerprint."
                          : bool(vr.readable)
                            ? "Warning: the copy does not match its fingerprint."
                            : "The copy could not be read."}
                      </p>
                    )}
                    {op.id === id && (
                      <pre className="mt-2 max-h-48 overflow-auto bg-cream p-2 text-xs">
                        {JSON.stringify(op.record, null, 2)}
                      </pre>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      {(verify.err || open.err) && (
        <p role="alert" className="text-sm text-red-700">
          {verify.err || open.err}
        </p>
      )}
    </div>
  );
}

/* ---------- processing register ---------- */
const BASIS = [
  { id: "consent", label: "Consent" },
  { id: "contract", label: "Contract" },
  { id: "legal_obligation", label: "Legal obligation" },
  { id: "vital_interests", label: "Vital interests" },
  { id: "public_task", label: "Public task" },
  { id: "legitimate_interests", label: "Legitimate interests" },
];
const csvList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function RegisterTab() {
  const q = useGet<unknown>(`${B}/processing`);
  const gaps = useGet<unknown>(`${B}/processors/gaps`);
  const act = useAction(() => q.reload());
  const [f, setF] = useState({
    name: "",
    purpose: "",
    basis: "legal_obligation",
    categories: "",
    subjects: "",
    recipients: "",
    retention: "",
    transfers: "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const rows = asArr<Rec>(q.data);
  const g = useFilter(rows, (r) => `${str(r.name)} ${str(r.purpose)}`);
  const late = rows.filter((r) => bool(r.reviewOverdue)).length;
  const missing = asArr<Rec>(gaps.data);
  const valid =
    f.name.trim() &&
    f.purpose.trim() &&
    f.categories.trim() &&
    f.subjects.trim() &&
    f.retention.trim();
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Processing activities" value={rows.length} />
        <Figure label="Review overdue" value={late} tone={late ? "warn" : "ok"} />
        <Figure
          label="Handlers missing an agreement"
          value={missing.length}
          tone={missing.length ? "danger" : "ok"}
        />
      </FigureRow>
      {missing.length > 0 && (
        <Banner tone="danger" title="Outside organisations with no valid data agreement">
          {missing
            .map((m) => `${str(m.name)} (${bool(m.signed) ? "expired" : "not signed"})`)
            .join(", ")}
        </Banner>
      )}
      <Fold title="Record a processing activity">
        <form
          className="grid gap-3 lg:grid-cols-2"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/processing`,
                "POST",
                {
                  name: f.name,
                  purpose: f.purpose,
                  legalBasis: f.basis,
                  dataCategories: csvList(f.categories),
                  dataSubjects: csvList(f.subjects),
                  recipients: csvList(f.recipients),
                  retention: f.retention,
                  transfers: f.transfers || undefined,
                },
                "Recorded.",
              )
            )
              setF({
                name: "",
                purpose: "",
                basis: "legal_obligation",
                categories: "",
                subjects: "",
                recipients: "",
                retention: "",
                transfers: "",
              });
          }}
        >
          <Field label="Name of the activity" value={f.name} onChange={set("name")} required />
          <Choose
            labelText="Lawful basis"
            value={f.basis}
            onChange={set("basis")}
            options={BASIS}
          />
          <Field
            label="Why we do it"
            area
            rows={2}
            value={f.purpose}
            onChange={set("purpose")}
            required
          />
          <Field
            label="Data used (commas)"
            area
            rows={2}
            value={f.categories}
            onChange={set("categories")}
            required
            hint="Name, grades, phone"
          />
          <Field
            label="Whose data (commas)"
            value={f.subjects}
            onChange={set("subjects")}
            required
            hint="Students, staff"
          />
          <Field
            label="Who receives it (commas)"
            value={f.recipients}
            onChange={set("recipients")}
          />
          <Field
            label="How long it is kept"
            value={f.retention}
            onChange={set("retention")}
            required
            hint="Seven years after graduation"
          />
          <Field label="Sent outside Kenya?" value={f.transfers} onChange={set("transfers")} />
          <div className="lg:col-span-2">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !valid}>
              Save
            </button>
          </div>
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err} />
      <SearchBox label="Find an activity" value={g.query} onChange={g.setQuery} />
      <Loaded q={q}>
        {() =>
          g.shown.length === 0 ? (
            <Empty>No processing activities recorded.</Empty>
          ) : (
            <ul className="space-y-2">
              {g.shown.map((r) => (
                <li key={str(r.id)} className="border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{str(r.name)}</p>
                    <Dot
                      tone={bool(r.reviewOverdue) ? "warn" : "ok"}
                      text={
                        bool(r.reviewOverdue)
                          ? "Review overdue"
                          : `Reviewed ${r.reviewedAt ? when(str(r.reviewedAt)) : "—"}`
                      }
                    />
                  </div>
                  <p className="mt-1 text-ink/75">{str(r.purpose)}</p>
                  <p className="mt-1 text-xs text-ink/60">
                    {label(str(r.legalBasis))} · {andList(asArr<string>(r.dataCategories))} · kept{" "}
                    {str(r.retention)}
                  </p>
                  <div className="mt-2">
                    <TwoStep
                      label="Mark as reviewed"
                      sure="Yes, reviewed"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/processing/${encodeURIComponent(str(r.id))}/review`,
                          "POST",
                          undefined,
                          "Marked as reviewed.",
                        )
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- feature reviews ---------- */
function FeaturesTab() {
  const pending = useGet<unknown>(`${B}/feature-reviews/pending`);
  const cov = useGet<Rec>(`${B}/feature-reviews/coverage`);
  const act = useAction(() => {
    pending.reload();
    cov.reload();
  });
  const [code, setCode] = useState("");
  const [personal, setPersonal] = useState(true);
  const [summary, setSummary] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(pending.data);
  const c = rec(cov.data);
  const total = num(c.reviewed);
  const flagged = asArr<string>(c.personalDataWithoutApproval);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Reviewed" value={total} />
        <Figure label="Approved" value={num(c.approved)} tone="ok" />
        <Figure label="Waiting" value={num(c.pending)} tone={num(c.pending) ? "warn" : "ok"} />
        <Figure label="Changes needed" value={num(c.changesRequired)} />
      </FigureRow>
      {total > 0 && (
        <StackedBar
          label="Privacy reviews"
          parts={[
            { label: "Approved", value: num(c.approved), tone: "ok" },
            { label: "Waiting", value: num(c.pending), tone: "warn" },
            { label: "Changes needed", value: num(c.changesRequired), tone: "warn" },
            { label: "Rejected", value: num(c.rejected), tone: "danger" },
          ]}
        />
      )}
      {flagged.length > 0 && (
        <Banner tone="danger" title="Features that handle personal data without an approved review">
          {flagged.join(", ")}
        </Banner>
      )}
      <Card title="Ask for a privacy review of a feature">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/feature-reviews`,
                "POST",
                { featureCode: code.trim(), collectsPersonalData: personal, summary },
                "Review requested.",
              )
            ) {
              setCode("");
              setSummary("");
            }
          }}
        >
          <Field
            label="Feature code"
            value={code}
            onChange={setCode}
            required
            hint="From the feature register, for example LIB031."
          />
          <Check
            label="It collects or uses personal data"
            checked={personal}
            onChange={setPersonal}
          />
          <Field
            label="What data and why"
            area
            rows={3}
            value={summary}
            onChange={setSummary}
            max={1000}
            required
            hint="At least 20 characters."
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !code.trim() || summary.trim().length < 20}
          >
            Request review
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead title="Waiting for a decision" />
      <Loaded q={pending}>
        {() =>
          rows.length === 0 ? (
            <Empty>No reviews are waiting.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const key = str(r.featureCode);
                const n = note[key] ?? "";
                return (
                  <li key={key} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{key}</p>
                      <ToneBadge text={str(r.status)} />
                    </div>
                    <p className="mt-1">{str(r.summary)}</p>
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Note (required unless approving)"
                        value={n}
                        onChange={(v) => setNote((x) => ({ ...x, [key]: v }))}
                        max={500}
                      />
                      <div className="flex flex-wrap gap-4">
                        <TwoStep
                          label="Approve"
                          sure="Yes, approve"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/feature-reviews/${encodeURIComponent(key)}/decide`,
                              "POST",
                              { to: "approved", note: n },
                              "Approved.",
                            )
                          }
                        />
                        <TwoStep
                          label="Ask for changes"
                          sure="Yes, ask"
                          disabled={act.busy || n.trim().length < 10}
                          onYes={() =>
                            act.run(
                              `${B}/feature-reviews/${encodeURIComponent(key)}/decide`,
                              "POST",
                              { to: "changes_required", note: n },
                              "Changes requested.",
                            )
                          }
                        />
                        <TwoStep
                          danger
                          label="Reject"
                          sure="Yes, reject"
                          disabled={act.busy || n.trim().length < 10}
                          onYes={() =>
                            act.run(
                              `${B}/feature-reviews/${encodeURIComponent(key)}/decide`,
                              "POST",
                              { to: "rejected", note: n },
                              "Rejected.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- guardians and examiners ---------- */
const GSCOPE = [
  { id: "attendance", label: "Attendance" },
  { id: "grades", label: "Grades" },
  { id: "fees", label: "Fees" },
  { id: "timetable", label: "Timetable" },
  { id: "conduct", label: "Conduct" },
];
const ESCOPE = [
  { id: "contact", label: "Contact details" },
  { id: "identity", label: "ID numbers" },
  { id: "finance", label: "Fees" },
  { id: "health", label: "Health and counselling" },
];

function AccessTab({ dir }: { dir: Dir }) {
  const ex = useGet<unknown>(`${B}/examiner-restrictions`);
  const act = useAction(() => ex.reload());
  const [stu, setStu] = useState("");
  const [guard, setGuard] = useState("");
  const [rel, setRel] = useState("");
  const [scopes, setScopes] = useState<string[]>(["grades", "attendance"]);
  const [days, setDays] = useState("180");
  const [examiner, setExaminer] = useState("");
  const [eScopes, setEScopes] = useState<string[]>(["contact", "identity"]);
  const [anon, setAnon] = useState(true);
  const [eDays, setEDays] = useState("30");
  const [verifyId, setVerifyId] = useState("");
  const rows = asArr<Rec>(ex.data);
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Link a guardian to a learner">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/guardians`,
                  "POST",
                  {
                    studentUserId: stu,
                    guardianUserId: guard,
                    relationship: rel,
                    scopes,
                    days: Number(days),
                  },
                  "Link proposed. It starts once verified.",
                )
              ) {
                setStu("");
                setGuard("");
                setRel("");
              }
            }}
          >
            <PersonPicker
              labelText="Learner"
              value={stu}
              onChange={setStu}
              people={dir.people}
              ok={dir.ok}
              roles={["STUDENT"]}
            />
            <PersonPicker
              labelText="Guardian (observer account)"
              value={guard}
              onChange={setGuard}
              people={dir.people}
              ok={dir.ok}
              roles={["OBSERVER"]}
            />
            <Field
              label="Relationship"
              value={rel}
              onChange={setRel}
              max={60}
              required
              hint="Mother, father, sponsor …"
            />
            <ChipGroup
              labelText="What the guardian may see"
              options={GSCOPE}
              value={scopes}
              onChange={setScopes}
              hint="Counselling, medical and support notes are never shared."
            />
            <NumberField
              label="Link lasts"
              value={days}
              onChange={setDays}
              min={1}
              max={365}
              suffix="days"
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || !stu || !guard || !rel || scopes.length === 0}
            >
              Propose link
            </button>
            <Hint>
              The learner must have switched on guardian sharing. They are told and can remove the
              link.
            </Hint>
          </form>
        </Card>
        <Card title="Verify or withdraw a link">
          <div className="space-y-3">
            <Field
              label="Link id"
              value={verifyId}
              onChange={setVerifyId}
              hint="Shown in the learner's record or the confirmation message."
            />
            <div className="flex flex-wrap gap-4">
              <TwoStep
                label="Verify"
                sure="Yes, verify"
                disabled={act.busy || !verifyId}
                onYes={() =>
                  act.run(
                    `${B}/guardians/${encodeURIComponent(verifyId)}/verify`,
                    "POST",
                    undefined,
                    "Verified. The guardian can now see the agreed items.",
                  )
                }
              />
              <TwoStep
                danger
                label="Withdraw"
                sure="Yes, withdraw"
                disabled={act.busy || !verifyId}
                onYes={() =>
                  act.run(
                    `${B}/guardians/${encodeURIComponent(verifyId)}/revoke`,
                    "POST",
                    undefined,
                    "Withdrawn.",
                  )
                }
              />
            </div>
          </div>
        </Card>
      </Cols>
      <Card title="Limit what an external examiner can see">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/examiner-restrictions`,
                "POST",
                {
                  examinerUserId: examiner,
                  categories: eScopes,
                  anonymise: anon,
                  days: Number(eDays),
                },
                "Restriction set.",
              )
            )
              setExaminer("");
          }}
        >
          <PersonPicker
            labelText="Examiner"
            value={examiner}
            onChange={setExaminer}
            people={dir.people}
            ok={dir.ok}
          />
          <ChipGroup
            labelText="Hide these from them"
            options={ESCOPE}
            value={eScopes}
            onChange={setEScopes}
          />
          <Toggle label="Replace student names with codes" on={anon} onChange={setAnon} />
          <NumberField
            label="Applies for"
            value={eDays}
            onChange={setEDays}
            min={1}
            max={365}
            suffix="days"
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !examiner || eScopes.length === 0}
          >
            Set restriction
          </button>
        </form>
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title="Examiner restrictions in force" />
      <Loaded q={ex}>
        {() =>
          rows.length === 0 ? (
            <Empty>No restrictions have been set.</Empty>
          ) : (
            <DataTable
              caption="Examiner restrictions"
              rows={rows}
              rowKey={(r) => str(r.id)}
              columns={[
                {
                  key: "e",
                  head: "Examiner",
                  cell: (r) => nameOf(dir.people, str(r.examinerUserId)),
                },
                {
                  key: "c",
                  head: "Hidden",
                  cell: (r) =>
                    andList(asArr<string>(r.categories).map((x) => label(x).toLowerCase())),
                },
                { key: "a", head: "Names hidden", cell: (r) => (bool(r.anonymise) ? "Yes" : "No") },
                {
                  key: "u",
                  head: "Until",
                  cell: (r) => (r.expiresAt ? when(str(r.expiresAt)) : "—"),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) =>
                    r.revokedAt ? (
                      <span className="text-xs text-ink/60">Removed</span>
                    ) : (
                      <TwoStep
                        danger
                        label="Remove"
                        sure="Yes, remove"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/examiner-restrictions/${encodeURIComponent(str(r.id))}/revoke`,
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
    </div>
  );
}

/* ---------- training and AI ---------- */
function TrainingTab() {
  const comp = useGet<Rec>(`${B}/training/compliance`);
  const act = useAction(() => comp.reload());
  const ai = useAction();
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [roles, setRoles] = useState("*");
  const [due, setDue] = useState("30");
  const [fresh, setFresh] = useState(false);
  const [feature, setFeature] = useState("");
  const [provider, setProvider] = useState("");
  const [sent, setSent] = useState("");
  const [kept, setKept] = useState("");
  const [optOut, setOptOut] = useState(true);
  const [pub, setPub] = useState(true);
  const c = rec(comp.data);
  const od = asArr<Rec>(c.overdue);
  const pctDone = num(c.completionPercent);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Staff" value={num(c.staff)} />
        <Figure
          label="Completion"
          value={`${pctDone}%`}
          tone={pctDone >= 90 ? "ok" : pctDone >= 60 ? "warn" : "danger"}
        />
        <Figure
          label="Acknowledgements done"
          value={`${num(c.completed)} of ${num(c.requiredAcknowledgements)}`}
        />
        <Figure
          label="People overdue"
          value={num(c.overdueCount)}
          tone={num(c.overdueCount) ? "warn" : "ok"}
        />
      </FigureRow>
      <Meter value={pctDone} label="Training completion" tone={pctDone >= 90 ? "ok" : "warn"} />
      <Cols>
        <Card title="Add or update a training module">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/training`,
                  "POST",
                  {
                    code: code.trim(),
                    title,
                    requiredRoles: roles
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                    dueDays: Number(due),
                    newVersion: fresh,
                    active: true,
                  },
                  "Module saved.",
                )
              ) {
                setCode("");
                setTitle("");
              }
            }}
          >
            <Field
              label="Code"
              value={code}
              onChange={setCode}
              max={20}
              required
              hint="Capitals, for example DPA-BASICS."
            />
            <Field label="Title" value={title} onChange={setTitle} max={120} required />
            <Field
              label="Roles that must do it"
              value={roles}
              onChange={setRoles}
              hint="Commas. Use * for everyone."
            />
            <NumberField
              label="Due within"
              value={due}
              onChange={setDue}
              min={1}
              max={365}
              suffix="days"
            />
            <Check
              label="This is a new version: everyone must do it again"
              checked={fresh}
              onChange={setFresh}
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || !code || title.trim().length < 5}
            >
              Save module
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        </Card>
        <Card title="Remind people who are overdue">
          <p className="text-sm">
            Sends a notice to each of the {num(c.overdueCount)} people below.
          </p>
          <div className="mt-3">
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || od.length === 0}
              onClick={() => act.run(`${B}/training/remind`, "POST", undefined, "Reminders sent.")}
            >
              Send reminders
            </button>
          </div>
          {od.length > 0 && (
            <BarList
              items={od
                .slice(0, 8)
                .map((o) => ({ label: str(o.email), value: asArr(o.modules).length }))}
            />
          )}
        </Card>
      </Cols>
      {od.length > 0 && (
        <DataTable
          caption="People with overdue privacy training"
          rows={od}
          rowKey={(r) => str(r.userId)}
          pageSize={10}
          columns={[
            { key: "e", head: "Person", cell: (r) => str(r.email), sort: (r) => str(r.email) },
            { key: "m", head: "Overdue modules", cell: (r) => asArr<string>(r.modules).join(", ") },
          ]}
        />
      )}
      <Fold title="Publish what an AI feature does with data">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await ai.run(
                `${B}/ai`,
                "POST",
                {
                  feature: feature.trim(),
                  provider,
                  dataSent: sent
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                  retention: kept,
                  optOutAllowed: optOut,
                  publish: pub,
                },
                "Disclosure saved.",
              )
            ) {
              setFeature("");
              setProvider("");
              setSent("");
              setKept("");
            }
          }}
        >
          <Field
            label="Feature"
            value={feature}
            onChange={setFeature}
            required
            hint="For example study_assistant."
          />
          <Field label="Provider" value={provider} onChange={setProvider} required />
          <Field label="Data it sends (commas)" value={sent} onChange={setSent} required />
          <Field label="How long the provider keeps it" value={kept} onChange={setKept} required />
          <Toggle label="People may opt out" on={optOut} onChange={setOptOut} />
          <Toggle label="Show it to everyone now" on={pub} onChange={setPub} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={ai.busy || !feature || !provider || !sent || !kept}
          >
            Save disclosure
          </button>
          <Notice msg={ai.msg} err={ai.err} />
        </form>
      </Fold>
    </div>
  );
}

/* ---------- audit reports ---------- */
function ReportsTab() {
  const hist = useGet<unknown>(`${B}/audit-reports`);
  const make = useCall<Rec>();
  const [period, setPeriod] = useState("365");
  const [open, setOpen] = useState("");
  const one = useGet<Rec>(open ? `${B}/audit-reports/${encodeURIComponent(open)}` : null, [open]);
  const rows = asArr<Rec>(hist.data);
  const made = rec(make.data);
  const summaryOf = (r: Rec) => rec(r.summary);
  return (
    <div className="space-y-4">
      <Card title="Make a privacy audit report">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const out = await make.call(`${B}/audit-reports`, "POST", {
              periodDays: Number(period),
            });
            if (out) hist.reload();
          }}
        >
          <NumberField
            label="Look back"
            value={period}
            onChange={setPeriod}
            min={30}
            max={1095}
            suffix="days"
            hint="30 to 1095 days."
          />
          <button className="btn-primary disabled:opacity-50" disabled={make.busy}>
            {make.busy ? "Working…" : "Make report"}
          </button>
        </form>
        {make.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {make.err}
          </p>
        )}
        {make.data && (
          <p role="status" className="mt-2 text-sm text-green-800">
            Report made. Privacy score {num(made.score)} out of 100.
          </p>
        )}
      </Card>
      <SubHead title="Earlier reports" />
      <Loaded q={hist}>
        {() =>
          rows.length === 0 ? (
            <Empty>No reports yet.</Empty>
          ) : (
            <DataTable
              caption="Privacy audit reports"
              rows={rows}
              rowKey={(r) => str(r.id)}
              initialSort={{ key: "at", dir: -1 }}
              pageSize={8}
              columns={[
                {
                  key: "at",
                  head: "Made",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "p",
                  head: "Period",
                  cell: (r) => `${num(r.periodDays, num(summaryOf(r).periodDays))} days`,
                },
                {
                  key: "s",
                  head: "Score",
                  align: "right",
                  cell: (r) => (
                    <span
                      className={
                        num(r.score) >= 80
                          ? "text-forest"
                          : num(r.score) >= 60
                            ? "text-gold-dark"
                            : "text-red-700"
                      }
                    >
                      {num(r.score)}
                    </span>
                  ),
                  sort: (r) => num(r.score),
                },
                {
                  key: "o",
                  head: "",
                  cell: (r) => (
                    <button
                      type="button"
                      className="text-sm underline"
                      onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                    >
                      {open === str(r.id) ? "Hide" : "Read"}
                    </button>
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      {open && (
        <Loaded q={one}>
          {(d) => (
            <Card title={`Report from ${when(str(d.createdAt))}`}>
              <KeyValue
                items={[
                  { k: "Privacy score", v: `${num(d.score)} / 100` },
                  ...Object.entries(rec(d.summary))
                    .filter(([, v]) => typeof v !== "object")
                    .map(([k, v]) => ({ k: label(k), v: String(v) })),
                ]}
              />
            </Card>
          )}
        </Loaded>
      )}
    </div>
  );
}

export default function AdminPrivacyOffice() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.privacyoffice.tab", "health");
  const dir = useDirectory();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Data protection office"
        intro="Keep the college's handling of personal data in order: answer deletion requests, run the incident register, tell people what is collected, set retention, review new features and prove it all in an audit report."
      />
      <div className="mt-4">
        <PortalSection title="Data protection">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Data protection office sections" />
          <TabPanel id={tab}>
            {tab === "health" && <HealthTab go={setTab} />}
            {tab === "deletion" && <DeletionTab dir={dir} />}
            {tab === "incidents" && <IncidentsTab />}
            {tab === "notices" && <NoticesTab />}
            {tab === "retention" && <RetentionTab />}
            {tab === "register" && <RegisterTab />}
            {tab === "features" && <FeaturesTab />}
            {tab === "access" && <AccessTab dir={dir} />}
            {tab === "training" && <TrainingTab />}
            {tab === "reports" && <ReportsTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
