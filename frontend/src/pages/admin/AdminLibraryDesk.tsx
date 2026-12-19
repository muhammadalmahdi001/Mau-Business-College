// A57 — the library staff desk: which online resources are reachable, the broken-link queue, the approval queue for new resources, licences and access that are about to end,
// resources readers rate poorly or that lack an accessible alternative, bulk import with a preview and export, and the outside catalogue, feed and video providers.
// Real routes (under /registry-lib): GET /availability/report, POST /availability/check-all|/availability/:id/check, GET /broken, POST /resources/:id/resolve-broken, GET /approval/queue, POST /approval/setting|/resources/:id/decide,
// GET /licences/expiring, POST /licences/warn, GET /access-expiry/soon, POST /access-expiry|/access-expiry/sweep, GET /low-rated|/missing-alternatives|/recommendations|/download-policies|/database-usage,
// POST /resources/:id/download-policy, GET /import/template, POST /import/preview|/import/commit, GET /export, GET|POST /providers, GET /providers/isbn|feed|video, POST /providers/isbn/catalogue|feed/import|video/catalogue.
// The server decides who may act. Replaces generated forms for LIB005–LIB050 on the staff side.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  SearchBox,
  StatusPill,
  TwoStep,
  dayOnly,
  plural,
  stamp,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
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
  clip,
  downloadFrom,
  first,
  inDays,
  label,
  num,
  parseCsv,
  rec,
  saveCsv,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-lib";
const TABS = [
  { id: "avail", label: "Availability and broken links" },
  { id: "approve", label: "Approvals" },
  { id: "licence", label: "Licences and access" },
  { id: "quality", label: "Quality" },
  { id: "import", label: "Import and export" },
  { id: "providers", label: "Providers" },
];

/* ---------- availability and broken ---------- */
function AvailTab() {
  const rep = useGet<Rec>(`${B}/availability/report`);
  const broken = useGet<Rec>(`${B}/broken`);
  const all = useAction(() => rep.reload());
  const one = useAction(() => rep.reload());
  const fix = useAction(() => {
    broken.reload();
    rep.reload();
  });
  const [limit, setLimit] = useState("50");
  const [note, setNote] = useState<Record<string, string>>({});
  const r = rec(rep.data);
  const rows = asArr<Rec>(r, "resources", "items", "rows", "down");
  const f = useFilter(rows, (x) => first(x.title, x.url));
  const bq = asArr<Rec>(broken.data, "items", "rows", "reports");
  const up = num(r.up, num(r.available));
  const down = num(r.down, rows.length);
  const unknown = num(r.unknown, num(r.unchecked));
  return (
    <div className="space-y-4">
      <Loaded q={rep}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Resources checked" value={num(r.total, up + down + unknown)} />
              <Figure label="Reachable" value={up} tone="ok" />
              <Figure label="Not reachable" value={down} tone={down ? "danger" : "ok"} />
              <Figure
                label="Last full check"
                value={
                  first(r.lastCheckedAt, r.checkedAt)
                    ? dayOnly(first(r.lastCheckedAt, r.checkedAt))
                    : "never"
                }
              />
            </FigureRow>
            <StackedBar
              label="Resource availability"
              parts={[
                { label: "Reachable", value: up, tone: "ok" },
                { label: "Not reachable", value: down, tone: "danger" },
                { label: "Not checked", value: unknown },
              ]}
            />
          </>
        )}
      </Loaded>
      <Card title="Check resources now">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void all.run(
              `${B}/availability/check-all`,
              "POST",
              { limit: Number(limit) },
              "Check finished.",
            );
          }}
        >
          <NumberField
            label="How many to check"
            value={limit}
            onChange={setLimit}
            min={1}
            max={500}
            hint="Oldest checks first."
          />
          <button className="btn-primary disabled:opacity-50" disabled={all.busy}>
            {all.busy ? "Checking…" : "Check now"}
          </button>
        </form>
        <Notice msg={all.msg} err={all.err || one.err} />
      </Card>
      <Card title="Resources that could not be reached">
        <SearchBox
          value={f.query}
          onChange={f.setQuery}
          label="Filter"
          placeholder="Filter by title or address"
        />
        <div className="mt-2">
          <Loaded q={rep}>
            {() =>
              f.shown.length === 0 ? (
                <Hint>Everything checked is reachable.</Hint>
              ) : (
                <DataTable
                  caption="Resources not reachable"
                  rows={f.shown}
                  rowKey={(x, i) => str(x.id, String(i))}
                  columns={[
                    {
                      key: "t",
                      head: "Resource",
                      cell: (x) => (
                        <span className="font-medium">{clip(first(x.title, "Resource"), 60)}</span>
                      ),
                      sort: (x) => first(x.title),
                    },
                    {
                      key: "s",
                      head: "Problem",
                      cell: (x) =>
                        first(
                          x.error,
                          x.reason,
                          x.statusCode ? `HTTP ${num(x.statusCode)}` : "No answer",
                        ),
                    },
                    {
                      key: "w",
                      head: "Last checked",
                      cell: (x) => stamp(first(x.checkedAt, x.lastCheckedAt)),
                      sort: (x) => first(x.checkedAt, x.lastCheckedAt),
                    },
                    {
                      key: "a",
                      head: "",
                      cell: (x) => (
                        <button
                          type="button"
                          className="text-navy underline"
                          disabled={one.busy}
                          onClick={() =>
                            one.run(
                              `${B}/availability/${str(x.id)}/check`,
                              "POST",
                              {},
                              "Checked again.",
                            )
                          }
                        >
                          Check again
                        </button>
                      ),
                    },
                  ]}
                />
              )
            }
          </Loaded>
        </div>
      </Card>
      <Card
        title={`Broken links reported by readers (${bq.length})`}
        tone={bq.length ? "warn" : undefined}
      >
        <Notice msg={fix.msg} err={fix.err} />
        <Loaded q={broken}>
          {() =>
            bq.length === 0 ? (
              <Hint>No open reports.</Hint>
            ) : (
              <ul className="divide-y divide-line">
                {bq.map((b, i) => {
                  const id = str(b.resourceId, str(b.id));
                  return (
                    <li key={id || i} className="py-2 text-sm">
                      <p className="font-medium">
                        {first(b.title, b.resourceTitle, "Resource")}{" "}
                        <span className="text-xs font-normal text-ink/60">
                          · {plural(num(b.reports, num(b.count, 1)), "report")}
                        </span>
                      </p>
                      {first(b.detail, b.lastDetail) && (
                        <p className="text-ink/70">“{clip(first(b.detail, b.lastDetail), 120)}”</p>
                      )}
                      <div className="mt-1 flex flex-wrap items-end gap-2">
                        <div className="min-w-[14rem] flex-1">
                          <Field
                            label="What you did"
                            value={note[id] ?? ""}
                            onChange={(v) => setNote({ ...note, [id]: v })}
                            max={300}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn-primary disabled:opacity-50"
                          disabled={fix.busy || (note[id] ?? "").trim().length < 3}
                          onClick={() =>
                            fix.run(
                              `${B}/resources/${id}/resolve-broken`,
                              "POST",
                              { note: note[id].trim() },
                              "Marked as fixed. Readers are told.",
                            )
                          }
                        >
                          Mark as fixed
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- approvals ---------- */
function ApproveTab() {
  const q = useGet<Rec>(`${B}/approval/queue`);
  const act = useAction(() => q.reload());
  const setting = useAction(() => q.reload());
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(q.data, "items", "rows", "queue");
  const on =
    bool(rec(q.data).approvalRequired) || bool(rec(q.data).on) || bool(rec(q.data).enabled);
  return (
    <div className="space-y-4">
      <Card title="New resources need approval">
        <Toggle
          label="A librarian must approve each new resource before readers see it"
          on={on}
          onChange={(v) =>
            setting.run(
              `${B}/approval/setting`,
              "POST",
              { on: v },
              v ? "Approval is now required." : "Approval is no longer required.",
            )
          }
          hint="Turn this on for open submissions from trainers."
        />
        <Notice msg={setting.msg} err={setting.err} />
      </Card>
      <Card title={`Waiting for a decision (${rows.length})`}>
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Hint>The queue is empty.</Hint>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((r, i) => {
                  const id = str(r.id);
                  return (
                    <li key={id || i} className="py-3 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-medium">{first(r.title, "Resource")}</p>
                        <ToneBadge text={first(r.type, r.kind, "resource")} tone="neutral" />
                      </div>
                      <p className="text-xs text-ink/60">
                        {first(r.author)}{" "}
                        {first(r.submittedByName, r.submittedBy)
                          ? `· sent in by ${first(r.submittedByName, r.submittedBy)}`
                          : ""}{" "}
                        {first(r.submittedAt) ? `· ${stamp(first(r.submittedAt))}` : ""}
                      </p>
                      {first(r.url) && /^https?:/.test(first(r.url)) && (
                        <a
                          className="text-navy underline"
                          href={first(r.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open it to check
                        </a>
                      )}
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div className="min-w-[14rem] flex-1">
                          <Field
                            label="Note to the sender"
                            value={note[id] ?? ""}
                            onChange={(v) => setNote({ ...note, [id]: v })}
                            max={300}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn-primary disabled:opacity-50"
                          disabled={act.busy}
                          onClick={() =>
                            act.run(
                              `${B}/resources/${id}/decide`,
                              "POST",
                              { approve: true, note: note[id]?.trim() || undefined },
                              "Approved and published.",
                            )
                          }
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn-secondary disabled:opacity-50"
                          disabled={act.busy || (note[id] ?? "").trim().length < 3}
                          onClick={() =>
                            act.run(
                              `${B}/resources/${id}/decide`,
                              "POST",
                              { approve: false, note: note[id].trim() },
                              "Sent back.",
                            )
                          }
                        >
                          Send back
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- licences and access ---------- */
function LicenceTab() {
  const lic = useGet<Rec>(`${B}/licences/expiring`);
  const soon = useGet<Rec>(`${B}/access-expiry/soon`);
  const warn = useAction(() => lic.reload());
  const sweep = useAction(() => soon.reload());
  const add = useAction(() => soon.reload());
  const [resourceId, setResourceId] = useState("");
  const [userId, setUserId] = useState("");
  const [reason, setReason] = useState("");
  const ls = asArr<Rec>(lic.data, "items", "rows", "licences");
  const ss = asArr<Rec>(soon.data, "items", "rows", "access");
  return (
    <div className="space-y-4">
      <Cols>
        <Card
          title="Licences about to run out"
          action={
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={warn.busy}
              onClick={() =>
                warn.run(`${B}/licences/warn`, "POST", {}, "Warnings sent to the owners.")
              }
            >
              Warn the owners
            </button>
          }
        >
          <Notice msg={warn.msg} err={warn.err} />
          <Loaded q={lic}>
            {() =>
              ls.length === 0 ? (
                <Hint>No licence ends soon.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {ls.map((l, i) => {
                    const d = inDays(first(l.expiresAt, l.expiryDate) || null);
                    return (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <span>
                          <span className="font-medium">
                            {first(l.title, l.resourceTitle, "Resource")}
                          </span>
                          <span className="block text-xs text-ink/60">
                            {first(l.holder, l.licensor)}
                          </span>
                        </span>
                        <ToneBadge
                          text={
                            d === null ? "no date" : d < 0 ? "expired" : `${plural(d, "day")} left`
                          }
                          tone={d !== null && d <= 14 ? "danger" : "warn"}
                        />
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card
          title="Reader access that ends soon"
          action={
            <TwoStep
              label="Remove expired access"
              sure="Yes, remove"
              onYes={() =>
                sweep.run(`${B}/access-expiry/sweep`, "POST", {}, "Expired access removed.")
              }
            />
          }
        >
          <Notice msg={sweep.msg} err={sweep.err} />
          <Loaded q={soon}>
            {() =>
              ss.length === 0 ? (
                <Hint>No access is ending soon.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {ss.map((s, i) => (
                    <li key={i} className="py-1.5">
                      {first(s.userName, s.user, "A reader")} ·{" "}
                      {first(s.title, s.resourceTitle, "resource")}{" "}
                      <span className="text-xs text-ink/60">
                        ends {dayOnly(first(s.expiresAt))}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Card title="Give a reader time-limited access">
        <form
          className="grid items-end gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add
              .run(
                `${B}/access-expiry`,
                "POST",
                { resourceId: resourceId.trim(), userId: userId.trim(), reason: reason.trim() },
                "Access recorded.",
              )
              .then(() => {
                setReason("");
              });
          }}
        >
          <Field
            label="Resource code"
            value={resourceId}
            onChange={setResourceId}
            max={40}
            required
            hint="From the resource page."
          />
          <Field label="Reader code" value={userId} onChange={setUserId} max={40} required />
          <Field label="Reason" value={reason} onChange={setReason} max={200} required />
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={add.busy || !resourceId.trim() || !userId.trim() || reason.trim().length < 3}
          >
            Record
          </button>
        </form>
        <Notice msg={add.msg} err={add.err} />
        <Hint>
          The server works out the end date from the licence. Readers are told a week before.
        </Hint>
      </Card>
    </div>
  );
}

/* ---------- quality ---------- */
function QualityTab() {
  const low = useGet<Rec>(`${B}/low-rated`);
  const missing = useGet<Rec>(`${B}/missing-alternatives`);
  const reco = useGet<Rec>(`${B}/recommendations`);
  const pol = useGet<Rec>(`${B}/download-policies`);
  const usage = useGet<Rec>(`${B}/database-usage`);
  const [rid, setRid] = useState("");
  const [policy, setPolicy] = useState("");
  const act = useAction();
  const lr = asArr<Rec>(low.data, "items", "rows");
  const ms = asArr<Rec>(missing.data, "items", "rows");
  const rc = asArr<Rec>(reco.data, "items", "rows", "recommendations");
  const pols = asArr<string | Rec>(pol.data, "policies", "items").map((p) =>
    typeof p === "string"
      ? { id: p, label: label(p) }
      : { id: first(p.key, p.id, p.policy), label: first(p.label, label(first(p.key, p.policy))) },
  );
  const us = asArr<Rec>(usage.data, "items", "rows", "databases");
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Resources readers rate poorly">
          <Loaded q={low}>
            {() =>
              lr.length === 0 ? (
                <Hint>No resource has a low rating.</Hint>
              ) : (
                <DataTable
                  caption="Low rated resources"
                  rows={lr}
                  rowKey={(r, i) => str(r.id, str(r.resourceId, String(i)))}
                  pageSize={8}
                  columns={[
                    {
                      key: "t",
                      head: "Resource",
                      cell: (r) => clip(first(r.title, "Resource"), 56),
                    },
                    {
                      key: "r",
                      head: "Rating",
                      cell: (r) => num(r.avg, num(r.rating)).toFixed(1),
                      sort: (r) => num(r.avg, num(r.rating)),
                      align: "right",
                    },
                    {
                      key: "n",
                      head: "Votes",
                      cell: (r) => num(r.votes, num(r.count)),
                      align: "right",
                    },
                  ]}
                />
              )
            }
          </Loaded>
        </Card>
        <Card title="No accessible alternative yet">
          <Loaded q={missing}>
            {() =>
              ms.length === 0 ? (
                <Hint>Every resource has an alternative format, or none needs one.</Hint>
              ) : (
                <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
                  {ms.map((m, i) => (
                    <li key={i} className="py-1.5">
                      <span className="font-medium">{clip(first(m.title), 60)}</span>{" "}
                      <span className="text-xs text-ink/60">{label(first(m.type, m.kind))}</span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <Hint>Add audio, large print or a transcript from the resource page.</Hint>
        </Card>
      </Cols>
      <Cols>
        <Card title="What readers are being recommended">
          <Loaded q={reco}>
            {() =>
              rc.length === 0 ? (
                <Hint>No recommendations yet.</Hint>
              ) : (
                <BarList
                  items={rc.slice(0, 8).map((r) => ({
                    label: clip(first(r.title, "Resource"), 40),
                    value: num(r.score, num(r.count, 1)),
                  }))}
                />
              )
            }
          </Loaded>
        </Card>
        <Card title="Download rule for a resource">
          <form
            className="grid items-end gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act.run(
                `${B}/resources/${rid.trim()}/download-policy`,
                "POST",
                { policy },
                "Rule saved.",
              );
            }}
          >
            <Field label="Resource code" value={rid} onChange={setRid} max={40} required />
            <Pick
              label="Readers may"
              value={policy}
              onChange={setPolicy}
              options={
                pols.length
                  ? pols
                  : [
                      { id: "allow", label: "Download" },
                      { id: "view_only", label: "View only" },
                      { id: "deny", label: "Not download" },
                    ]
              }
              none="Choose…"
            />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || !rid.trim() || !policy}
            >
              Save
            </button>
          </form>
          <Notice msg={act.msg} err={act.err} />
        </Card>
      </Cols>
      <Card title="Subscribed databases and how much they are used">
        <Loaded q={usage}>
          {() =>
            us.length === 0 ? (
              <Hint>No database use recorded.</Hint>
            ) : (
              <DataTable
                caption="Database use"
                rows={us}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  { key: "n", head: "Database", cell: (r) => first(r.name, r.title) },
                  {
                    key: "o",
                    head: "Opens",
                    cell: (r) => num(r.opens, num(r.count)),
                    sort: (r) => num(r.opens, num(r.count)),
                    align: "right",
                  },
                  {
                    key: "u",
                    head: "Readers",
                    cell: (r) => num(r.users, num(r.readers)),
                    align: "right",
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- import and export ---------- */
function ImportTab() {
  const tpl = useGet<Rec>(`${B}/import/template`);
  const [csv, setCsv] = useState("");
  const prev = useCall<Rec>();
  const commit = useCall<Rec>();
  const [ok, setOk] = useState(false);
  const rows = parseCsv(csv);
  const head = rows[0] ?? [];
  const body = rows.slice(1);
  const errs = asArr<Rec | string>(prev.data, "errors", "problems", "invalid");
  const t = first(
    rec(tpl.data).csv,
    rec(tpl.data).template,
    typeof tpl.data === "string" ? tpl.data : "",
  );
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="1. Start from the template">
          <p className="text-sm text-ink/70">
            Download the template, fill one row per resource, save it as CSV and paste it below.
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={!t}
              onClick={() => {
                const r = parseCsv(t);
                saveCsv("library-import-template.csv", r[0] ?? [], r.slice(1));
              }}
            >
              Download template
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void downloadFrom(`${B}/export`, "library-export.csv")}
            >
              Export the whole catalogue
            </button>
          </div>
          {t && (
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-navy underline">
                See the columns
              </summary>
              <p className="mt-1 text-sm">{parseCsv(t)[0]?.join(", ")}</p>
            </details>
          )}
        </Card>
        <Card title="2. Paste your CSV">
          <Field
            label="CSV text"
            value={csv}
            onChange={(v) => {
              setCsv(v);
              setOk(false);
              prev.setData(null);
              commit.setData(null);
            }}
            area
            rows={8}
            max={200000}
            hint="Nothing is saved until you press Import."
          />
          <div className="mt-2 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={prev.busy || body.length === 0}
              onClick={() => prev.call(`${B}/import/preview`, "POST", { csv })}
            >
              Preview
            </button>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Load a CSV file"
              className="text-sm"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setCsv(await f.text());
                  setOk(false);
                }
                e.target.value = "";
              }}
            />
          </div>
          {prev.err && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {prev.err}
            </p>
          )}
        </Card>
      </Cols>
      {body.length > 0 && (
        <Card title={`${plural(body.length, "row")} read from your text`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line">
                  {head.map((h, i) => (
                    <th key={i} className="pb-1 pr-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {body.slice(0, 8).map((r, i) => (
                  <tr key={i}>
                    {head.map((_, j) => (
                      <td key={j} className="py-1 pr-3">
                        {clip(r[j] ?? "", 40)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {body.length > 8 && <Hint>Showing the first 8 rows.</Hint>}
        </Card>
      )}
      {prev.data && (
        <Card title="3. Check the preview" tone={errs.length ? "warn" : "ok"}>
          <KeyValue
            items={[
              {
                k: "Will be added",
                v: String(num(prev.data.valid, num(prev.data.toAdd, num(prev.data.new)))),
              },
              {
                k: "Already in the catalogue",
                v: String(num(prev.data.duplicates, num(prev.data.existing))),
              },
              { k: "Problems", v: String(errs.length) },
            ]}
          />
          {errs.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-red-700">
              {errs.slice(0, 15).map((e, i) => (
                <li key={i}>
                  {typeof e === "string"
                    ? e
                    : `Row ${num(rec(e).row)}: ${first(rec(e).message, rec(e).error)}`}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 space-y-2">
            <Check
              label="I have checked the preview and want to import these rows"
              checked={ok}
              onChange={setOk}
            />
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={!ok || commit.busy}
              onClick={() => commit.call(`${B}/import/commit`, "POST", { csv })}
            >
              {commit.busy ? "Importing…" : "Import"}
            </button>
          </div>
          {commit.err && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {commit.err}
            </p>
          )}
          {commit.data && (
            <Banner
              tone="ok"
              title={`Imported ${num(commit.data.added, num(commit.data.created, num(commit.data.imported)))} resources`}
            >
              {first(commit.data.message)}
            </Banner>
          )}
        </Card>
      )}
    </div>
  );
}

/* ---------- providers ---------- */
function ProviderPanel({
  title,
  listPath,
  kind,
  children,
}: {
  title: string;
  listPath: string;
  kind: string;
  children: (reload: () => void) => React.ReactNode;
}) {
  const q = useGet<Rec>(listPath);
  const rows = asArr<Rec>(q.data, "items", "rows", "providers", "results", "indexes");
  const configured = bool(rec(q.data).configured) || rows.length > 0;
  return (
    <Card
      title={title}
      action={
        <ToneBadge text={configured ? "set up" : "not set up"} tone={configured ? "ok" : "warn"} />
      }
    >
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            {first(rec(q.data).message, rec(q.data).note) && (
              <p className="text-sm text-ink/70">{first(rec(q.data).message, rec(q.data).note)}</p>
            )}
            {rows.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {rows.slice(0, 10).map((r, i) => (
                  <li key={i} className="py-1">
                    {first(r.name, r.title, r.url, r.index)}{" "}
                    {first(r.subject) && (
                      <span className="text-xs text-ink/60">· {first(r.subject)}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {children(q.reload)}
          </div>
        )}
      </Loaded>
      <span className="sr-only">{kind}</span>
    </Card>
  );
}

function ProvidersTab() {
  const all = useGet<Rec>(`${B}/providers`);
  const add = useAction(() => all.reload());
  const [kind, setKind] = useState("isbn");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [env, setEnv] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [isbn, setIsbn] = useState("");
  const [subject, setSubject] = useState("");
  const [vurl, setVurl] = useState("");
  const [vsub, setVsub] = useState("");
  const [idx, setIdx] = useState("");
  const catalogue = useAction();
  const video = useAction();
  const feed = useAction();
  const list = asArr<Rec>(all.data, "items", "rows", "providers");
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Outside services need the college’s own account.">
        A provider only shows as “set up” when its key is in the server settings. Nothing here
        pretends a missing service works.
      </Banner>
      <Cols>
        <ProviderPanel title="Book details by ISBN" listPath={`${B}/providers/isbn`} kind="isbn">
          {(reload) => (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void catalogue
                  .run(
                    `${B}/providers/isbn/catalogue`,
                    "POST",
                    { isbn: isbn.replace(/[\s-]/g, ""), subject: subject.trim() || undefined },
                    "Book added to the catalogue.",
                  )
                  .then(reload);
              }}
            >
              <Field
                label="ISBN"
                value={isbn}
                onChange={setIsbn}
                max={17}
                hint="10 or 13 digits."
              />
              <Field label="Subject" value={subject} onChange={setSubject} max={80} />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={
                  catalogue.busy || !/^\d{9}[\dXx]$|^\d{13}$/.test(isbn.replace(/[\s-]/g, ""))
                }
              >
                Look up and add
              </button>
              <Notice msg={catalogue.msg} err={catalogue.err} />
            </form>
          )}
        </ProviderPanel>
        <ProviderPanel title="Video lessons" listPath={`${B}/providers/video`} kind="video">
          {(reload) => (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void video
                  .run(
                    `${B}/providers/video/catalogue`,
                    "POST",
                    { url: vurl.trim(), subject: vsub.trim() || undefined },
                    "Video added.",
                  )
                  .then(reload);
              }}
            >
              <Field label="Video address" type="url" value={vurl} onChange={setVurl} max={300} />
              <Field label="Subject" value={vsub} onChange={setVsub} max={80} />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={video.busy || !/^https:\/\//.test(vurl.trim())}
              >
                Add video
              </button>
              <Notice msg={video.msg} err={video.err} />
            </form>
          )}
        </ProviderPanel>
      </Cols>
      <ProviderPanel title="Open-access feed" listPath={`${B}/providers/feed`} kind="feed">
        {(reload) => (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void feed
                .run(
                  `${B}/providers/feed/import`,
                  "POST",
                  {
                    indexes: idx
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  },
                  "Feed imported.",
                )
                .then(reload);
            }}
          >
            <Field
              label="Which feeds to import"
              value={idx}
              onChange={setIdx}
              hint="Comma-separated names from the list above."
            />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={feed.busy || !idx.trim()}
            >
              Import now
            </button>
            <Notice msg={feed.msg} err={feed.err} />
          </form>
        )}
      </ProviderPanel>
      <Card title="Providers on file">
        <Loaded q={all}>
          {() =>
            list.length === 0 ? (
              <Empty>No provider has been added.</Empty>
            ) : (
              <DataTable
                caption="Providers"
                rows={list}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  {
                    key: "n",
                    head: "Name",
                    cell: (r) => <span className="font-medium">{first(r.name)}</span>,
                  },
                  { key: "k", head: "Kind", cell: (r) => label(first(r.kind)) },
                  { key: "u", head: "Address", cell: (r) => clip(first(r.baseUrl), 50) },
                  {
                    key: "s",
                    head: "Status",
                    cell: (r) => <StatusPill status={bool(r.enabled) ? "active" : "off"} />,
                  },
                ]}
              />
            )
          }
        </Loaded>
        <Fold title="Add a provider">
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void add
                .run(
                  `${B}/providers`,
                  "POST",
                  {
                    kind,
                    name: name.trim(),
                    baseUrl: url.trim(),
                    secretEnv: env.trim() || undefined,
                    enabled,
                  },
                  "Provider saved.",
                )
                .then(() => {
                  setName("");
                  setUrl("");
                  setEnv("");
                });
            }}
          >
            <Pick
              label="Kind"
              value={kind}
              onChange={setKind}
              options={[
                { id: "isbn", label: "ISBN lookup" },
                { id: "feed", label: "Open-access feed" },
                { id: "video", label: "Video" },
                { id: "database", label: "Database" },
              ]}
            />
            <Field label="Name" value={name} onChange={setName} max={80} required />
            <Field
              label="Base address"
              type="url"
              value={url}
              onChange={setUrl}
              max={300}
              required
              hint="Must start with https://."
            />
            <Field
              label="Server setting that holds its key"
              value={env}
              onChange={setEnv}
              max={60}
              hint="The name only, never the key itself."
            />
            <Toggle label="Switch on" on={enabled} onChange={setEnabled} />
            <div>
              <button
                className="btn-primary disabled:opacity-50"
                disabled={add.busy || name.trim().length < 2 || !/^https:\/\//.test(url.trim())}
              >
                Save provider
              </button>
            </div>
          </form>
          <Notice msg={add.msg} err={add.err} />
        </Fold>
      </Card>
    </div>
  );
}

export default function AdminLibraryDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a57.libdesk.tab", "avail");
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Library desk"
        intro="Keep the digital library working: find broken links, approve new resources, watch licences and access dates, improve quality, and bring resources in from outside."
      />
      <div className="mt-4">
        <PortalSection title="Library">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Library desk sections" />
          <TabPanel id={tab}>
            {tab === "avail" && <AvailTab />}
            {tab === "approve" && <ApproveTab />}
            {tab === "licence" && <LicenceTab />}
            {tab === "quality" && <QualityTab />}
            {tab === "import" && <ImportTab />}
            {tab === "providers" && <ProvidersTab />}
          </TabPanel>
        </PortalSection>
      </div>
      <RelatedTools area="trainerReadingLists" />
    </PortalShell>
  );
}
