// A58 COM — the delivery desk: how many messages reached people and by which channel, the failed and dead deliveries with a retry, bounced addresses, message templates in each language,
// the communication audit trail and escalations, consent on someone's behalf, a person's message history, and the test and sweep buttons.
// Real routes (under /registry-com): GET /email/status|/sms/status|/push/status, GET /deliveries/report, GET /deliveries-dead, POST /deliveries/:id/retry|/deliveries/sweep,
// GET /dedupe/report, GET /suppressions, POST /suppressions/lift|/bounces, GET|POST /templates, PUT /templates/:id/active, DELETE /templates/:id, POST /templates/preview,
// GET /audit, GET /audit/export, GET /escalations, POST /escalations/sweep|/scheduled/sweep|/live-reminders/sweep|/feedback-release/sweep, POST /email/test|/sms/test,
// POST /users/:id/consent, GET /users/:id/consent-history|/users/:id/history|/users/:id/quiet-check.
// The server decides who may act. Replaces generated forms for COM002–COM035 on the operations side.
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
  PageHeader,
  Segmented,
  StackedBar,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  downloadFrom,
  first,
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
  nameOf,
  useDirectory,
  type Person,
} from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-com";
const TABS = [
  { id: "over", label: "Overview" },
  { id: "log", label: "Deliveries and retries" },
  { id: "bounce", label: "Bounced addresses" },
  { id: "tpl", label: "Templates" },
  { id: "audit", label: "Audit trail" },
  { id: "person", label: "One person" },
  { id: "ops", label: "Tests and sweeps" },
];
type Dir = { people: Person[]; ok: boolean | null };

const SINCE = [
  { id: "1", label: "Last day" },
  { id: "7", label: "Last week" },
  { id: "30", label: "Last month" },
];
const sinceIso = (days: string) => new Date(Date.now() - Number(days) * 86400000).toISOString();

/* ---------- overview ---------- */
function OverviewTab() {
  const [days, setDays] = useState("7");
  const rep = useGet<Rec>(`${B}/deliveries/report?since=${encodeURIComponent(sinceIso(days))}`, [
    days,
  ]);
  const email = useGet<Rec>(`${B}/email/status`);
  const sms = useGet<Rec>(`${B}/sms/status`);
  const push = useGet<Rec>(`${B}/push/status`);
  const dup = useGet<Rec>(`${B}/dedupe/report?days=${days}`, [days]);
  const stats = rec(rec(rep.data).stats);
  const by = rec(stats.byChannel);
  const channels = Object.keys(by);
  const rate =
    stats.successRatePct === null || stats.successRatePct === undefined
      ? null
      : num(stats.successRatePct);
  const dupRows = asArr<Rec>(dup.data, "rows", "byCategory", "groups");
  const dupTotal = num(
    first(rec(dup.data).duplicates, rec(dup.data).blocked, rec(dup.data).total),
    dupRows.reduce((s, r) => s + num(first(r.count, rec(r._count).all)), 0),
  );
  const cfg = (name: string, r: Rec, extra?: string) => (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <Dot
        tone={bool(r.configured) ? "ok" : "danger"}
        text={`${name}: ${bool(r.configured) ? "connected" : "not set up"}`}
      />
      <span className="text-xs text-ink/60">{bool(r.configured) ? extra : str(r.hint)}</span>
    </li>
  );
  return (
    <div className="space-y-4">
      <Segmented name="Period" value={days} onChange={setDays} options={SINCE} />
      <Loaded q={rep}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Messages" value={num(stats.total)} />
              <Figure label="Delivered" value={num(stats.sent)} tone="ok" />
              <Figure
                label="Problems"
                value={num(stats.problems)}
                tone={num(stats.problems) ? "danger" : "ok"}
              />
              <Figure
                label="Success rate"
                value={rate === null ? "—" : `${rate}%`}
                tone={
                  rate === null ? undefined : rate >= 95 ? "ok" : rate >= 85 ? "warn" : "danger"
                }
              />
            </FigureRow>
            {rate !== null && (
              <Meter
                value={rate}
                label="Delivery success rate"
                tone={rate >= 95 ? "ok" : rate >= 85 ? "warn" : "danger"}
              />
            )}
            {channels.length === 0 ? (
              <Empty>No messages were sent in this period.</Empty>
            ) : (
              <Cols n={channels.length > 2 ? 3 : 2}>
                {channels.map((c) => {
                  const row = rec(by[c]);
                  return (
                    <Card key={c} title={label(c)}>
                      <StackedBar
                        label={`${label(c)} messages by result`}
                        parts={Object.entries(row).map(([k, v]) => ({
                          label: label(k),
                          value: num(v),
                          tone:
                            k === "sent"
                              ? ("ok" as const)
                              : ["failed", "dead", "bounced"].includes(k)
                                ? ("danger" as const)
                                : ("warn" as const),
                        }))}
                      />
                    </Card>
                  );
                })}
              </Cols>
            )}
          </>
        )}
      </Loaded>
      <Card title="Are the channels connected?">
        <ul className="divide-y divide-line">
          {cfg("E-mail", rec(email.data), `from ${str(rec(email.data).from)}`)}
          {cfg("Text messages", rec(sms.data), bool(rec(sms.data).sandbox) ? "test mode" : "live")}
          {cfg("Push notices", rec(push.data), "ready")}
        </ul>
      </Card>
      <Card title="Duplicates stopped">
        <Loaded q={dup}>
          {() => (
            <div className="space-y-2">
              <p className="text-sm">
                {plural(dupTotal, "message")} held back because the person had just received the
                same thing.
              </p>
              {dupRows.length > 0 && (
                <BarList
                  items={dupRows
                    .slice(0, 8)
                    .map((r) => ({
                      label: `${label(str(r.category))} · ${label(str(r.channel))}`,
                      value: num(first(r.count, rec(r._count).all)),
                    }))}
                />
              )}
            </div>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- log and retries ---------- */
function LogTab({ dir }: { dir: Dir }) {
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [days, setDays] = useState("7");
  const qs = `since=${encodeURIComponent(sinceIso(days))}${status ? `&status=${status}` : ""}${channel ? `&channel=${channel}` : ""}`;
  const rep = useGet<Rec>(`${B}/deliveries/report?${qs}`, [status, channel, days]);
  const dead = useGet<unknown>(`${B}/deliveries-dead`);
  const act = useAction(() => {
    rep.reload();
    dead.reload();
  });
  const rows = asArr<Rec>(rep.data, "rows");
  const f = useFilter(
    rows,
    (r) => `${nameOf(dir.people, str(r.userId))} ${str(r.category)} ${str(r.lastError)}`,
  );
  const deadRows = asArr<Rec>(dead.data);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Choose
          labelText="Result"
          value={status}
          onChange={setStatus}
          none="Any"
          options={["queued", "sent", "failed", "dead", "bounced"].map((s) => ({
            id: s,
            label: label(s),
          }))}
        />
        <Choose
          labelText="Channel"
          value={channel}
          onChange={setChannel}
          none="Any"
          options={["email", "sms", "push", "in_app"].map((s) => ({ id: s, label: label(s) }))}
        />
        <Choose labelText="Period" value={days} onChange={setDays} options={SINCE} />
      </div>
      <Notice msg={act.msg} err={act.err} />
      <SubHead
        title="Deliveries"
        action={<SearchBox label="Find" value={f.query} onChange={f.setQuery} />}
      />
      <Loaded q={rep}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No deliveries match.</Empty>
          ) : (
            <DataTable
              caption="Deliveries"
              rows={f.shown}
              rowKey={(r) => str(r.id)}
              pageSize={15}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                {
                  key: "u",
                  head: "To",
                  cell: (r) => nameOf(dir.people, str(r.userId)),
                  sort: (r) => nameOf(dir.people, str(r.userId)),
                },
                { key: "c", head: "Channel", cell: (r) => label(str(r.channel)) },
                { key: "k", head: "Kind", cell: (r) => label(str(r.category)) },
                { key: "s", head: "Result", cell: (r) => <ToneBadge text={str(r.status)} /> },
                {
                  key: "a",
                  head: "Tries",
                  align: "right",
                  cell: (r) => num(r.attempts),
                  sort: (r) => num(r.attempts),
                },
                { key: "e", head: "Problem", cell: (r) => str(r.lastError) || "—" },
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "r",
                  head: "",
                  cell: (r) =>
                    ["failed", "dead", "bounced"].includes(str(r.status)) ? (
                      <button
                        type="button"
                        className="text-sm underline"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/deliveries/${encodeURIComponent(str(r.id))}/retry`,
                            "POST",
                            undefined,
                            "Retrying now.",
                          )
                        }
                      >
                        Retry
                      </button>
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
      <SubHead
        title={`Given up on (${deadRows.length})`}
        hint="These failed every retry. Fix the address or the channel, then retry."
      />
      <Loaded q={dead}>
        {() =>
          deadRows.length === 0 ? (
            <Empty>No dead deliveries.</Empty>
          ) : (
            <DataTable
              caption="Dead deliveries"
              rows={deadRows}
              rowKey={(r) => str(r.id)}
              pageSize={8}
              columns={[
                { key: "t", head: "Message", cell: (r) => str(r.title) },
                { key: "c", head: "Channel", cell: (r) => label(str(r.channel)) },
                { key: "a", head: "Address", cell: (r) => str(r.address) },
                { key: "e", head: "Last problem", cell: (r) => str(r.lastError) },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Retry"
                      sure="Yes, retry"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/deliveries/${encodeURIComponent(str(r.id))}/retry`,
                          "POST",
                          undefined,
                          "Retrying now.",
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

/* ---------- bounces ---------- */
function BounceTab() {
  const [all, setAll] = useState(false);
  const q = useGet<unknown>(`${B}/suppressions${all ? "?all=1" : ""}`, [all]);
  const act = useAction(() => q.reload());
  const [chan, setChan] = useState("email");
  const [addr, setAddr] = useState("");
  const [why, setWhy] = useState("");
  const rows = asArr<Rec>(q.data);
  const f = useFilter(rows, (r) => `${str(r.address)} ${str(r.reason)}`);
  return (
    <div className="space-y-4">
      <Explain title="Why addresses are paused">
        When a message bounces, we stop sending to that address so the college is not marked as a
        spammer. Lift the pause once the address is fixed.
      </Explain>
      <Cols>
        <Card title="Pause an address by hand">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/bounces`,
                  "POST",
                  { channel: chan, address: addr, reason: why },
                  "Address paused.",
                )
              ) {
                setAddr("");
                setWhy("");
              }
            }}
          >
            <Choose
              labelText="Channel"
              value={chan}
              onChange={setChan}
              options={[
                { id: "email", label: "E-mail" },
                { id: "sms", label: "Text" },
              ]}
            />
            <Field label="Address or number" value={addr} onChange={setAddr} required />
            <Field label="Reason" value={why} onChange={setWhy} max={300} required />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || !addr || !why}
            >
              Pause it
            </button>
          </form>
        </Card>
        <Card title="Paused addresses">
          <Toggle label="Include ones already lifted" on={all} onChange={setAll} />
          <p className="mt-2 text-sm">
            {plural(rows.filter((r) => !r.liftedAt).length, "address", "addresses")} paused now.
          </p>
        </Card>
      </Cols>
      <Notice msg={act.msg} err={act.err} />
      <SearchBox label="Find an address" value={f.query} onChange={f.setQuery} />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No paused addresses.</Empty>
          ) : (
            <DataTable
              caption="Paused addresses"
              rows={f.shown}
              rowKey={(r) => str(r.id, `${str(r.channel)}-${str(r.address)}`)}
              pageSize={12}
              columns={[
                {
                  key: "a",
                  head: "Address",
                  cell: (r) => str(r.address),
                  sort: (r) => str(r.address),
                },
                { key: "c", head: "Channel", cell: (r) => label(str(r.channel)) },
                { key: "r", head: "Reason", cell: (r) => str(r.reason) },
                {
                  key: "at",
                  head: "Paused",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) =>
                    r.liftedAt ? (
                      <Dot tone="ok" text="Lifted" />
                    ) : (
                      <TwoStep
                        label="Lift the pause"
                        sure="Yes, lift"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/suppressions/lift`,
                            "POST",
                            { channel: str(r.channel), address: str(r.address) },
                            "Pause lifted.",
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

/* ---------- templates ---------- */
const LANGS = [
  { id: "en", label: "English" },
  { id: "sw", label: "Kiswahili" },
];
function TemplatesTab() {
  const q = useGet<unknown>(`${B}/templates`);
  const act = useAction(() => q.reload());
  const prev = useCall<Rec>();
  const [f, setF] = useState({
    key: "",
    language: "en",
    channel: "email",
    subject: "",
    body: "",
    placeholders: "",
  });
  const [vars, setVars] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const groups = asArr<Rec>(q.data);
  const g = useFilter(groups, (r) => str(r.key));
  const holders = f.placeholders
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const inBody = [...f.body.matchAll(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g)].map((m) => m[1]);
  const undeclared = inBody.filter((x) => !holders.includes(x));
  const p = rec(prev.data);
  return (
    <div className="space-y-4">
      <Fold title="Write or change a template" open={groups.length === 0}>
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/templates`,
                "POST",
                {
                  key: f.key.trim(),
                  language: f.language,
                  channel: f.channel,
                  subject: f.subject || null,
                  body: f.body,
                  placeholders: holders,
                },
                "Template saved.",
              )
            )
              setF({
                key: "",
                language: "en",
                channel: "email",
                subject: "",
                body: "",
                placeholders: "",
              });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label="Key"
              value={f.key}
              onChange={set("key")}
              required
              hint="For example fee_reminder."
            />
            <Choose
              labelText="Language"
              value={f.language}
              onChange={set("language")}
              options={LANGS}
            />
            <Choose
              labelText="Channel"
              value={f.channel}
              onChange={set("channel")}
              options={[
                { id: "email", label: "E-mail" },
                { id: "sms", label: "Text" },
                { id: "push", label: "Push" },
                { id: "in_app", label: "In the portal" },
              ]}
            />
          </div>
          {f.channel === "email" && (
            <Field label="Subject" value={f.subject} onChange={set("subject")} max={200} />
          )}
          <Field
            label="Message"
            area
            rows={5}
            value={f.body}
            onChange={set("body")}
            required
            hint="Put placeholders in double curly brackets."
          />
          <Field
            label="Placeholders"
            value={f.placeholders}
            onChange={set("placeholders")}
            hint="Commas, for example name, amount."
          />
          {undeclared.length > 0 && (
            <Banner tone="warn">
              The message uses {undeclared.join(", ")} but it is not in the placeholder list.
            </Banner>
          )}
          {holders.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {holders.map((h) => (
                <Field
                  key={h}
                  label={`Sample for ${h}`}
                  value={vars[h] ?? ""}
                  onChange={(v) => setVars((x) => ({ ...x, [h]: v }))}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={prev.busy || !f.key || !f.body}
              onClick={() =>
                prev.call(`${B}/templates/preview`, "POST", {
                  key: f.key.trim(),
                  language: f.language,
                  channel: f.channel,
                  vars,
                })
              }
            >
              Preview (saved version)
            </button>
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || !f.key || !f.body || undeclared.length > 0}
            >
              Save template
            </button>
          </div>
          {prev.err && (
            <p role="alert" className="text-sm text-red-700">
              {prev.err}
            </p>
          )}
          {prev.data && (
            <pre className="whitespace-pre-wrap bg-cream p-3 text-sm">
              {str(p.subject) ? `${str(p.subject)}\n\n` : ""}
              {str(first(p.body, p.text))}
            </pre>
          )}
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err} />
      <SearchBox label="Find a template" value={g.query} onChange={g.setQuery} />
      <Loaded q={q}>
        {() =>
          g.shown.length === 0 ? (
            <Empty>No templates yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {g.shown.map((t) => (
                <li key={str(t.key)} className="border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{label(str(t.key))}</p>
                    {asArr<string>(t.missingLanguages).length > 0 && (
                      <Dot
                        tone="warn"
                        text={`Missing: ${asArr<string>(t.missingLanguages).join(", ")}`}
                      />
                    )}
                  </div>
                  <ul className="mt-2 divide-y divide-line">
                    {asArr<Rec>(t.variants).map((v) => (
                      <li key={str(v.id)} className="py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {str(v.language).toUpperCase()} · {label(str(v.channel))}
                            {!bool(v.active) && (
                              <span className="ml-2 text-xs text-red-700">switched off</span>
                            )}
                          </span>
                          <span className="flex items-center gap-4">
                            <Toggle
                              label="Active"
                              on={bool(v.active)}
                              disabled={act.busy}
                              onChange={(on) =>
                                act.run(
                                  `${B}/templates/${encodeURIComponent(str(v.id))}/active`,
                                  "PUT",
                                  { active: on },
                                  on ? "Switched on." : "Switched off.",
                                )
                              }
                            />
                            <TwoStep
                              danger
                              label="Delete"
                              sure="Yes, delete"
                              disabled={act.busy}
                              onYes={() =>
                                act.run(
                                  `${B}/templates/${encodeURIComponent(str(v.id))}`,
                                  "DELETE",
                                  undefined,
                                  "Deleted.",
                                )
                              }
                            />
                          </span>
                        </div>
                        {!!v.subject && <p className="mt-1 font-medium">{str(v.subject)}</p>}
                        <p className="mt-1 whitespace-pre-wrap text-ink/75">{str(v.body)}</p>
                        <button
                          type="button"
                          className="mt-1 text-xs underline"
                          onClick={() =>
                            setF({
                              key: str(t.key),
                              language: str(v.language),
                              channel: str(v.channel),
                              subject: str(v.subject),
                              body: str(v.body),
                              placeholders: asArr<string>(v.placeholders).join(", "),
                            })
                          }
                        >
                          Edit a copy
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- audit ---------- */
function AuditTab({ dir }: { dir: Dir }) {
  const [action, setAction] = useState("");
  const [who, setWho] = useState("");
  const qs = [
    action ? `action=${encodeURIComponent(action)}` : "",
    who ? `userId=${encodeURIComponent(who)}` : "",
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`${B}/audit${qs ? `?${qs}` : ""}`, [action, who]);
  const esc = useGet<unknown>(`${B}/escalations`);
  const rows = asArr<Rec>(q.data);
  const f = useFilter(
    rows,
    (r) => `${str(r.what)} ${str(r.entityType)} ${nameOf(dir.people, str(r.by))}`,
  );
  const escRows = asArr<Rec>(esc.data);
  return (
    <div className="space-y-4">
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field
          label="Kind of action starts with"
          value={action}
          onChange={setAction}
          hint="For example SENT or CONSENT."
        />
        <PersonPicker
          labelText="By"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <button
          type="button"
          className="btn-secondary"
          onClick={() =>
            downloadFrom(
              `${B}/audit/export${action ? `?action=${encodeURIComponent(action)}` : ""}`,
              "communication-audit.csv",
            )
          }
        >
          Download CSV
        </button>
      </div>
      <SearchBox label="Find in the list" value={f.query} onChange={f.setQuery} />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No entries match.</Empty>
          ) : (
            <DataTable
              caption="Communication audit trail"
              rows={f.shown}
              rowKey={(r) => str(r.id)}
              pageSize={15}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(r.when)),
                  sort: (r) => str(r.when),
                },
                { key: "by", head: "By", cell: (r) => nameOf(dir.people, str(r.by)) },
                { key: "w", head: "What", cell: (r) => label(str(r.what).replace(/^COMM_/, "")) },
                {
                  key: "e",
                  head: "About",
                  cell: (r) => `${label(str(r.entityType))} ${str(r.entityId).slice(0, 8)}`,
                },
              ]}
            />
          )
        }
      </Loaded>
      <SubHead title="Escalations" hint="Messages that were not read in time and were passed up." />
      <Loaded q={esc}>
        {() =>
          escRows.length === 0 ? (
            <Empty>Nothing has been escalated.</Empty>
          ) : (
            <Timeline
              items={escRows
                .slice(0, 20)
                .map((e, i) => ({
                  id: str(e.id, String(i)),
                  at: str(e.escalatedAt),
                  title: label(str(first(e.kind, e.reason, "Escalated"))),
                  note: str(first(e.note, e.notificationId)),
                  tone: "warn" as const,
                }))}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- one person ---------- */
function PersonTab({ dir }: { dir: Dir }) {
  const [who, setWho] = useState("");
  const hist = useGet<unknown>(who ? `${B}/users/${encodeURIComponent(who)}/history` : null, [who]);
  const cons = useGet<unknown>(
    who ? `${B}/users/${encodeURIComponent(who)}/consent-history` : null,
    [who],
  );
  const quiet = useGet<Rec>(who ? `${B}/users/${encodeURIComponent(who)}/quiet-check` : null, [
    who,
  ]);
  const act = useAction(() => cons.reload());
  const [chan, setChan] = useState("email");
  const [cat, setCat] = useState("*");
  const [grant, setGrant] = useState(true);
  const h = asArr<Rec>(hist.data, "messages", "items", "history");
  const c = asArr<Rec>(cons.data);
  const qz = rec(quiet.data);
  return (
    <div className="space-y-4">
      <PersonPicker
        labelText="Person"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
      />
      {who && (
        <>
          <Card title="Would a message reach them now?">
            <Loaded q={quiet}>
              {() => (
                <p className="text-sm">
                  {bool(first(qz.held, qz.quiet, qz.quietNow))
                    ? "It is inside their quiet hours, so a normal message would wait."
                    : "It is outside their quiet hours. A message would be sent now."}
                </p>
              )}
            </Loaded>
          </Card>
          <Card title="Record their consent for them">
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                await act.run(
                  `${B}/users/${encodeURIComponent(who)}/consent`,
                  "POST",
                  { channel: chan, category: cat || "*", granted: grant },
                  "Recorded.",
                );
              }}
            >
              <Choose
                labelText="Channel"
                value={chan}
                onChange={setChan}
                options={[
                  { id: "email", label: "E-mail" },
                  { id: "sms", label: "Text" },
                  { id: "push", label: "Push" },
                ]}
              />
              <Field
                label="Kind of message"
                value={cat}
                onChange={setCat}
                hint="* means everything."
              />
              <Check label="They agree to receive these" checked={grant} onChange={setGrant} />
              <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
                Record
              </button>
              <Hint>
                Use this only when the person asked you in person or in writing. It is logged as
                done on their behalf.
              </Hint>
              <Notice msg={act.msg} err={act.err} />
            </form>
          </Card>
          <SubHead title="What they agreed to over time" />
          <Loaded q={cons}>
            {() =>
              c.length === 0 ? (
                <Empty>No consent records.</Empty>
              ) : (
                <DataTable
                  caption="Consent history"
                  rows={c}
                  rowKey={(r, i) => `${str(r.createdAt)}-${i}`}
                  pageSize={8}
                  columns={[
                    { key: "ch", head: "Channel", cell: (r) => label(str(r.channel)) },
                    {
                      key: "ca",
                      head: "Kind",
                      cell: (r) =>
                        str(r.category) === "*" ? "Everything" : label(str(r.category)),
                    },
                    {
                      key: "g",
                      head: "Choice",
                      cell: (r) => (
                        <ToneBadge
                          text={bool(r.granted) ? "agreed" : "declined"}
                          tone={bool(r.granted) ? "ok" : "danger"}
                        />
                      ),
                    },
                    { key: "s", head: "Source", cell: (r) => label(str(r.source)) },
                    { key: "at", head: "When", cell: (r) => when(str(r.createdAt)) },
                  ]}
                />
              )
            }
          </Loaded>
          <SubHead title="Messages sent to them" />
          <Loaded q={hist}>
            {() =>
              h.length === 0 ? (
                <Empty>No messages on record.</Empty>
              ) : (
                <DataTable
                  caption="Message history"
                  rows={h}
                  rowKey={(r, i) => str(r.id, String(i))}
                  pageSize={10}
                  columns={[
                    { key: "t", head: "Message", cell: (r) => str(first(r.title, r.what)) },
                    { key: "c", head: "Channel", cell: (r) => label(str(r.channel)) },
                    { key: "s", head: "Result", cell: (r) => <ToneBadge text={str(r.status)} /> },
                    {
                      key: "at",
                      head: "When",
                      cell: (r) => when(str(first(r.sentAt, r.createdAt, r.when))),
                    },
                  ]}
                />
              )
            }
          </Loaded>
        </>
      )}
    </div>
  );
}

/* ---------- tests and sweeps ---------- */
const SWEEPS = [
  {
    path: "/scheduled/sweep",
    title: "Send scheduled messages that are due",
    note: "Normally runs by itself every few minutes.",
  },
  {
    path: "/deliveries/sweep",
    title: "Retry failed deliveries that are due",
    note: "Picks up messages waiting for another try.",
  },
  {
    path: "/escalations/sweep",
    title: "Escalate unread urgent messages",
    note: "Passes unread urgent notices to a second person.",
  },
  {
    path: "/live-reminders/sweep",
    title: "Send live class reminders that are due",
    note: "Reminds learners shortly before a live class.",
  },
  {
    path: "/feedback-release/sweep",
    title: "Release feedback that was scheduled",
    note: "Tells learners their feedback is ready.",
  },
];
function OpsTab() {
  const mail = useAction();
  const text = useAction();
  const sweep = useCall<Rec>();
  const [to, setTo] = useState("");
  const [phone, setPhone] = useState("");
  const [ran, setRan] = useState("");
  const [chans, setChans] = useState<string[]>([]);
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Send a test e-mail">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              await mail.run(`${B}/email/test`, "POST", { to }, "Test e-mail sent.");
            }}
          >
            <Field label="To" type="email" value={to} onChange={setTo} required />
            <button className="btn-primary disabled:opacity-50" disabled={mail.busy || !to}>
              Send test
            </button>
            <Notice msg={mail.msg} err={mail.err} />
          </form>
        </Card>
        <Card title="Send a test text">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              await text.run(`${B}/sms/test`, "POST", { phone }, "Test text sent.");
            }}
          >
            <Field
              label="Phone"
              value={phone}
              onChange={setPhone}
              required
              hint="Kenyan mobile number."
            />
            <button className="btn-primary disabled:opacity-50" disabled={text.busy || !phone}>
              Send test
            </button>
            <Notice msg={text.msg} err={text.err} />
          </form>
        </Card>
      </Cols>
      <SubHead
        title="Run a background job now"
        hint="These already run on a timer. Use them after fixing a problem."
      />
      <ul className="space-y-2">
        {SWEEPS.map((s) => (
          <li
            key={s.path}
            className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
          >
            <div>
              <p className="font-medium">{s.title}</p>
              <p className="text-xs text-ink/60">{s.note}</p>
            </div>
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={sweep.busy}
              onClick={async () => {
                const r = await sweep.call(`${B}${s.path}`, "POST");
                if (r) setRan(`${s.title}: ${JSON.stringify(r).slice(0, 120)}`);
              }}
            >
              Run now
            </button>
          </li>
        ))}
      </ul>
      {sweep.err && (
        <p role="alert" className="text-sm text-red-700">
          {sweep.err}
        </p>
      )}
      {ran && (
        <p role="status" className="text-sm text-green-800">
          {ran}
        </p>
      )}
      <ChipGroup
        labelText="Channels to keep an eye on"
        options={[
          { id: "email", label: "E-mail" },
          { id: "sms", label: "Text" },
          { id: "push", label: "Push" },
        ]}
        value={chans}
        onChange={setChans}
        hint="A reminder for yourself; this does not change anything."
      />
      {chans.length > 0 && (
        <KeyValue
          items={chans.map((c) => ({
            k: label(c),
            v: "Check the Overview tab for its success rate",
          }))}
        />
      )}
    </div>
  );
}

export default function AdminDeliveryDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.delivery.tab", "over");
  const dir = useDirectory();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Delivery desk"
        intro="See whether messages reach people: success by channel, failed and bounced messages, templates in each language, the audit trail, and the tools to test and retry."
      />
      <div className="mt-4">
        <PortalSection title="Communications operations">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Delivery desk sections" />
          <TabPanel id={tab}>
            {tab === "over" && <OverviewTab />}
            {tab === "log" && <LogTab dir={dir} />}
            {tab === "bounce" && <BounceTab />}
            {tab === "tpl" && <TemplatesTab />}
            {tab === "audit" && <AuditTab dir={dir} />}
            {tab === "person" && <PersonTab dir={dir} />}
            {tab === "ops" && <OpsTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
