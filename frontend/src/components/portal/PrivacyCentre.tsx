// A58 PRV — the privacy centre for learners and staff: my choices, withdrawing consent, who I share with, asking for deletion, AI features and chat history,
// what each form collects, who else handles the data, guardians, privacy training and incidents that touched me.
// Real routes (under /registry-prv38): GET|POST /settings, POST /consent/withdraw, GET /consent/withdrawals, GET|POST /sharing, POST /sharing/:id/revoke,
// GET|POST /deletion/mine|/deletion, POST /deletion/:id/withdraw, GET /ai, POST /ai/:id/opt-out|/ai/:id/opt-in, POST /chat-history/delete, GET /notices, GET /notices/:id,
// GET /processors, GET /guardians/mine|/guardians/for-guardian, POST /guardians/:id/revoke, GET /training/mine, POST /training/:id/acknowledge, GET /incidents/mine.
// Replaces generated forms for PRV002, PRV007, PRV008, PRV009, PRV013, PRV017, PRV020, PRV023, PRV026 and PRV029.
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import { Card, Field, Figure, FigureRow, Meter, SubHead, TwoStep, plural } from "./ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  KeyValue,
  NumberField,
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
  usePersisted,
  type Rec,
} from "./ui57";
import { ChipGroup, Choose, Dot, Explain, andList, listText } from "./ui58";

const B = "/registry-prv38";
const TABS = [
  { id: "choices", label: "My choices" },
  { id: "sharing", label: "Who I share with" },
  { id: "deletion", label: "Ask for deletion" },
  { id: "ai", label: "AI and chats" },
  { id: "notices", label: "What is collected" },
  { id: "people", label: "Guardians, training, incidents" },
];

/* ---------- my choices ---------- */
const SETTINGS: { key: string; title: string; hint: string }[] = [
  {
    key: "showInDirectory",
    title: "Show me in the college directory",
    hint: "Classmates and staff can find your name.",
  },
  {
    key: "shareWithGuardian",
    title: "Let my guardian see my progress",
    hint: "Your guardian is added separately by the registry. Without this they cannot see anything.",
  },
  {
    key: "shareWithEmployers",
    title: "Let employers I choose see my results",
    hint: "Needed before you can give an employer a sharing permission.",
  },
  {
    key: "allowAnalytics",
    title: "Use my activity to improve teaching",
    hint: "Learning analytics that help staff spot who needs support.",
  },
  {
    key: "allowMarketing",
    title: "Send me news and offers",
    hint: "Course promotions and events. Never needed for your studies.",
  },
];
const WITHDRAW = [
  {
    id: "marketing",
    label: "News and offers",
    effect: "Stops marketing e-mail and switches that setting off.",
  },
  {
    id: "sharing",
    label: "All sharing",
    effect: "Ends every sharing permission and guardian sharing.",
  },
  {
    id: "analytics",
    label: "Learning analytics",
    effect: "Your activity is no longer used for analytics.",
  },
  { id: "ai", label: "AI features", effect: "Opts you out of every AI feature that allows it." },
  { id: "*", label: "Everything above", effect: "All four of the above at once." },
];

function ChoicesTab() {
  const q = useGet<Rec>(`${B}/settings`);
  const hist = useGet<unknown>(`${B}/consent/withdrawals`);
  const save = useAction(() => q.reload());
  const out = useAction(() => hist.reload());
  const [cat, setCat] = useState("marketing");
  const d = rec(q.data);
  const on = SETTINGS.filter((s) => bool(d[s.key])).length;
  const past = asArr<Rec>(hist.data, "withdrawals", "items");
  const picked = WITHDRAW.find((w) => w.id === cat);
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Cols>
            <Card title="What the college may do with my data">
              <div className="space-y-4">
                {SETTINGS.map((s) => (
                  <Toggle
                    key={s.key}
                    label={s.title}
                    hint={s.hint}
                    on={bool(d[s.key])}
                    disabled={save.busy}
                    onChange={(v) => save.run(`${B}/settings`, "POST", { [s.key]: v }, "Saved.")}
                  />
                ))}
                <Notice msg={save.msg} err={save.err} />
              </div>
            </Card>
            <div className="space-y-4">
              <Card title="At a glance">
                <FigureRow>
                  <Figure label="Switched on" value={`${on} of ${SETTINGS.length}`} />
                </FigureRow>
                <Meter
                  value={on}
                  max={SETTINGS.length}
                  label="Choices switched on"
                  tone="neutral"
                />
                <Hint>You can change any of these at any time. Changes apply straight away.</Hint>
              </Card>
              <Explain title="Your rights">
                You can see what the college holds about you, ask for corrections, ask for deletion
                where the law allows, and withdraw consent whenever you wish.
              </Explain>
            </div>
          </Cols>
        )}
      </Loaded>
      <Card title="Withdraw my consent">
        <form className="space-y-3" onSubmit={(ev) => ev.preventDefault()}>
          <Choose
            labelText="What to withdraw"
            value={cat}
            onChange={setCat}
            options={WITHDRAW.map((w) => ({ id: w.id, label: w.label }))}
          />
          {picked && <p className="text-sm text-ink/75">{picked.effect}</p>}
          <TwoStep
            danger
            label="Withdraw consent"
            sure="Yes, withdraw"
            disabled={out.busy}
            onYes={() =>
              out.run(`${B}/consent/withdraw`, "POST", { category: cat }, "Consent withdrawn.")
            }
          />
          <Notice msg={out.msg} err={out.err} />
        </form>
      </Card>
      <SubHead title="My earlier withdrawals" />
      <Loaded q={hist}>
        {() =>
          past.length === 0 ? (
            <Empty>You have not withdrawn anything.</Empty>
          ) : (
            <DataTable
              caption="Consent withdrawals"
              rows={past}
              rowKey={(r, i) => str(r.id, String(i))}
              pageSize={8}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                { key: "cat", head: "What", cell: (r) => label(str(r.category)) },
                { key: "eff", head: "Effects", cell: (r) => listText(r.effects) || "—" },
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- sharing ---------- */
const RECIPIENTS = [
  { id: "employer", label: "An employer" },
  { id: "guardian", label: "A guardian" },
  { id: "sponsor", label: "A sponsor" },
  { id: "institution", label: "Another institution" },
  { id: "other", label: "Someone else" },
];
const SHARE = [
  { id: "progress", label: "Progress" },
  { id: "grades", label: "Grades" },
  { id: "attendance", label: "Attendance" },
  { id: "contact", label: "Contact details" },
  { id: "certificates", label: "Certificates" },
  { id: "fees", label: "Fees" },
];

function SharingTab() {
  const q = useGet<unknown>(`${B}/sharing`);
  const act = useAction(() => q.reload());
  const [type, setType] = useState("employer");
  const [who, setWho] = useState("");
  const [cats, setCats] = useState<string[]>(["grades"]);
  const [purpose, setPurpose] = useState("");
  const [days, setDays] = useState("90");
  const rows = asArr<Rec>(q.data, "grants", "items");
  const active = rows.filter((r) => bool(r.active));
  const ended = rows.filter((r) => !bool(r.active));
  const ok =
    who.trim().length >= 3 && cats.length > 0 && purpose.trim().length >= 3 && Number(days) >= 1;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Active permissions" value={active.length} hint="You may have up to 20" />
        <Figure
          label="Ending within a week"
          value={active.filter((r) => (inDays(str(r.expiresAt)) ?? 99) <= 7).length}
          tone={active.some((r) => (inDays(str(r.expiresAt)) ?? 99) <= 7) ? "warn" : "ok"}
        />
        <Figure label="Ended or withdrawn" value={ended.length} />
      </FigureRow>
      <Cols>
        <Card title="Give someone access to part of my record">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/sharing`,
                  "POST",
                  {
                    recipientType: type,
                    recipientRef: who.trim(),
                    categories: cats,
                    purpose: purpose.trim(),
                    days: Number(days),
                  },
                  "Permission given.",
                )
              ) {
                setWho("");
                setPurpose("");
              }
            }}
          >
            <Choose labelText="Who is it" value={type} onChange={setType} options={RECIPIENTS} />
            <Field label="Their name or e-mail" value={who} onChange={setWho} max={200} required />
            <ChipGroup
              labelText="What they may see"
              options={SHARE}
              value={cats}
              onChange={setCats}
            />
            <Field
              label="Why"
              value={purpose}
              onChange={setPurpose}
              max={300}
              required
              hint="For example: job application at Kenya Power."
            />
            <NumberField
              label="For how long"
              value={days}
              onChange={setDays}
              min={1}
              max={365}
              suffix="days"
            />
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !ok}>
              Give permission
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        </Card>
        <Explain title="Good to know">
          A permission ends by itself on the date you choose. You can end it earlier at any time.
          Employers and guardians need the matching switch turned on in “My choices” first.
        </Explain>
      </Cols>
      <SubHead title="Active permissions" />
      <Loaded q={q}>
        {() =>
          active.length === 0 ? (
            <Empty>You are not sharing your record with anyone.</Empty>
          ) : (
            <ul className="space-y-2">
              {active.map((r) => {
                const left = inDays(str(r.expiresAt)) ?? 0;
                return (
                  <li key={str(r.id)} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        {str(r.recipientRef)}{" "}
                        <span className="font-normal text-ink/60">
                          ({label(str(r.recipientType)).toLowerCase()})
                        </span>
                      </p>
                      <Dot
                        tone={left <= 7 ? "warn" : "ok"}
                        text={`${plural(Math.max(0, left), "day")} left`}
                      />
                    </div>
                    <p className="mt-1 text-ink/75">
                      Can see{" "}
                      {andList(asArr<string>(r.categories).map((c) => label(c).toLowerCase()))}.
                      Reason: {str(r.purpose)}
                    </p>
                    <div className="mt-1">
                      <TwoStep
                        danger
                        label="Stop sharing"
                        sure="Yes, stop"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/sharing/${encodeURIComponent(str(r.id))}/revoke`,
                            "POST",
                            undefined,
                            "Sharing stopped.",
                          )
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      {ended.length > 0 && (
        <Fold title={`Earlier permissions (${ended.length})`}>
          <DataTable
            caption="Earlier sharing permissions"
            rows={ended}
            rowKey={(r) => str(r.id)}
            pageSize={8}
            columns={[
              { key: "who", head: "Shared with", cell: (r) => str(r.recipientRef) },
              { key: "what", head: "What", cell: (r) => listText(r.categories) },
              {
                key: "st",
                head: "Outcome",
                cell: (r) => <ToneBadge text={str(r.status, "ended")} />,
              },
              {
                key: "at",
                head: "Ended",
                cell: (r) => when(str(first(r.revokedAt, r.expiresAt))),
                sort: (r) => str(first(r.revokedAt, r.expiresAt)),
              },
            ]}
          />
        </Fold>
      )}
    </div>
  );
}

/* ---------- deletion ---------- */
const SCOPES = [
  { id: "ai_chats", label: "My support chat history", auto: true },
  { id: "saved_views", label: "Saved views and preferences", auto: true },
  { id: "sharing_grants", label: "Sharing permissions I gave", auto: true },
  { id: "ai_opt_outs", label: "My AI choices", auto: true },
  { id: "support_tickets", label: "Support tickets", auto: false },
  { id: "academic_record", label: "My academic record", auto: false },
  { id: "finance_record", label: "Fee and payment records", auto: false },
  { id: "account", label: "My account", auto: false },
];
const FLOW = ["requested", "approved", "executed"];

function DeletionTab() {
  const q = useGet<unknown>(`${B}/deletion/mine`);
  const act = useAction(() => q.reload());
  const [scopes, setScopes] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const rows = asArr<Rec>(q.data, "requests", "items");
  const open = rows.find((r) => ["requested", "approved"].includes(str(r.status)));
  const manual = scopes.filter((s) => SCOPES.find((x) => x.id === s && !x.auto));
  return (
    <div className="space-y-4">
      <Explain title="What happens to a request">
        The data protection team reviews it within a few weeks. Things we must keep by law, such as
        academic and fee records, are kept; the rest is deleted. You are told the outcome.
      </Explain>
      {!open && (
        <Card title="Ask for my data to be deleted">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/deletion`,
                  "POST",
                  { scopes, reason: reason.trim() },
                  "Request sent.",
                )
              ) {
                setScopes([]);
                setReason("");
              }
            }}
          >
            <ChipGroup
              labelText="What to delete"
              options={SCOPES.map((s) => ({ id: s.id, label: s.label }))}
              value={scopes}
              onChange={setScopes}
            />
            {manual.length > 0 && (
              <Banner tone="warn" title="Some of this is not deleted automatically">
                {andList(manual.map((m) => label(m).toLowerCase()))} must be reviewed by a person,
                and some of it has to be kept for the periods the law sets.
              </Banner>
            )}
            <Field
              label="Why"
              area
              rows={3}
              value={reason}
              onChange={setReason}
              max={500}
              required
              hint="A sentence is enough."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || scopes.length === 0 || reason.trim().length < 5}
            >
              Send request
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        </Card>
      )}
      {open && (
        <Banner tone="neutral" title="You already have a request being handled">
          You can send a new one when it is finished or withdrawn.
        </Banner>
      )}
      <SubHead title="My requests" />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have not asked for anything to be deleted.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const st = str(r.status);
                const at = FLOW.indexOf(st);
                const scs = asArr<Rec>(r.scopes);
                return (
                  <li key={str(r.id)} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">Asked {when(str(r.createdAt))}</p>
                      <ToneBadge text={st} />
                    </div>
                    {at >= 0 && (
                      <div className="mt-2">
                        <Steps
                          items={FLOW.map((s, i) => ({
                            id: s,
                            title: label(s),
                            state:
                              i < at
                                ? "done"
                                : i === at
                                  ? st === "executed"
                                    ? "done"
                                    : "current"
                                  : "locked",
                          }))}
                        />
                      </div>
                    )}
                    <ul className="mt-2 list-disc pl-5 text-xs text-ink/75">
                      {scs.map((s) => (
                        <li key={str(s.scope)}>
                          {label(str(s.scope))}:{" "}
                          {bool(s.willBeDeleted) ? "deleted" : "kept or reviewed by a person"}
                          {str(s.note) && ` — ${str(s.note)}`}
                        </li>
                      ))}
                    </ul>
                    {st === "requested" && (
                      <div className="mt-2">
                        <TwoStep
                          danger
                          label="Withdraw this request"
                          sure="Yes, withdraw"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/deletion/${encodeURIComponent(str(r.id))}/withdraw`,
                              "POST",
                              undefined,
                              "Withdrawn.",
                            )
                          }
                        />
                      </div>
                    )}
                    {str(r.decisionNote) && (
                      <p className="mt-1 text-xs text-ink/70">
                        Decision note: {str(r.decisionNote)}
                      </p>
                    )}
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

/* ---------- AI ---------- */
function AiTab() {
  const q = useGet<unknown>(`${B}/ai`);
  const act = useAction(() => q.reload());
  const wipe = useAction();
  const rows = asArr<Rec>(q.data, "features", "items");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No AI features have been published yet.</Empty>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {rows.map((r) => {
                const feature = str(r.feature);
                const out = bool(r.optedOut);
                const can = bool(r.canOptOut);
                return (
                  <li key={feature}>
                    <Card title={label(feature)} tone={out ? "warn" : undefined}>
                      <KeyValue
                        items={[
                          { k: "Provider", v: str(r.provider) },
                          { k: "Data it uses", v: listText(r.dataUsed) || "—" },
                          { k: "Kept for", v: str(r.keptFor) },
                        ]}
                      />
                      <div className="mt-3">
                        {can ? (
                          <Toggle
                            label={out ? "I have opted out" : "I use this feature"}
                            hint={
                              out
                                ? "Switch on to use it again."
                                : "Switch off to stop it using your data."
                            }
                            on={!out}
                            disabled={act.busy}
                            onChange={(v) =>
                              act.run(
                                `${B}/ai/${encodeURIComponent(feature)}/${v ? "opt-in" : "opt-out"}`,
                                "POST",
                                undefined,
                                v ? "You use this feature again." : "You have opted out.",
                              )
                            }
                          />
                        ) : (
                          <Hint>
                            This feature cannot be switched off for individuals. Ask the privacy
                            team if you have a concern.
                          </Hint>
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Card title="Delete my AI chat history" tone="danger">
        <p className="text-sm">
          Removes every message you have sent to the support assistant. Chats attached to a support
          ticket stay with the ticket.
        </p>
        <div className="mt-2">
          <TwoStep
            danger
            label="Delete my chats"
            sure="Yes, delete them"
            disabled={wipe.busy}
            onYes={() =>
              wipe.run(
                `${B}/chat-history/delete`,
                "POST",
                undefined,
                "Your chat history was deleted.",
              )
            }
          />
        </div>
        <div className="mt-2">
          <Notice msg={wipe.msg} err={wipe.err} />
        </div>
      </Card>
    </div>
  );
}

/* ---------- notices and processors ---------- */
function NoticeDetail({ formKey }: { formKey: string }) {
  const q = useGet<Rec>(`${B}/notices/${encodeURIComponent(formKey)}`);
  return (
    <Loaded q={q}>
      {(d) => {
        const lines = asArr<Rec>(d, "whatWeAsk");
        const rights = asArr<string>(d, "yourRights");
        return (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-ink/60">
              Version {num(d.version)} · published {when(str(d.publishedAt))}
            </p>
            <DataTable
              caption={`What ${first(d.title, formKey)} asks for`}
              rows={lines}
              rowKey={(r, i) => `${str(r.field, String(i))}`}
              pageSize={10}
              columns={[
                {
                  key: "f",
                  head: "We ask for",
                  cell: (r) => label(first(r.field, r.item, r.label)),
                },
                { key: "p", head: "Why", cell: (r) => first(r.purpose, r.why) },
                {
                  key: "b",
                  head: "Lawful basis",
                  cell: (r) => label(first(r.legalBasis, r.basis)),
                },
                {
                  key: "r",
                  head: "Required?",
                  cell: (r) => (r.required === undefined ? "—" : bool(r.required) ? "Yes" : "No"),
                },
              ]}
            />
            {rights.length > 0 && (
              <ul className="list-disc pl-5">
                {rights.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

function NoticesTab() {
  const notices = useGet<unknown>(`${B}/notices`);
  const proc = useGet<Rec>(`${B}/processors`);
  const rows = asArr<Rec>(notices.data, "notices", "items");
  const orgs = asArr<Rec>(proc.data, "organisations");
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <SubHead
        title="What each form collects, and why"
        hint="Open one to see every item we ask for."
      />
      <Loaded q={notices}>
        {() =>
          rows.length === 0 ? (
            <Empty>No privacy notices are published yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const key = str(r.formKey);
                return (
                  <li key={key} className="border border-line bg-white">
                    <button
                      type="button"
                      aria-expanded={open === key}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm"
                      onClick={() => setOpen(open === key ? "" : key)}
                    >
                      <span className="font-medium">{str(r.title)}</span>
                      <span className="text-xs text-ink/60">{plural(num(r.items), "item")}</span>
                    </button>
                    {open === key && (
                      <div className="border-t border-line p-4">
                        <NoticeDetail formKey={key} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <SubHead
        title="Organisations that handle college data"
        hint={`Updated ${first(rec(proc.data).updated, "—")}`}
      />
      <Loaded q={proc}>
        {() =>
          orgs.length === 0 ? (
            <Empty>No outside organisations are listed.</Empty>
          ) : (
            <DataTable
              caption="Organisations that handle college data"
              rows={orgs}
              rowKey={(r) => str(r.name)}
              pageSize={8}
              columns={[
                {
                  key: "n",
                  head: "Organisation",
                  cell: (r) => str(r.name),
                  sort: (r) => str(r.name),
                },
                { key: "w", head: "What they do", cell: (r) => str(r.whatTheyDo) },
                { key: "d", head: "Data", cell: (r) => listText(r.dataCategories) },
                { key: "c", head: "Country", cell: (r) => str(r.country) },
                {
                  key: "a",
                  head: "Agreement",
                  cell: (r) => (
                    <Dot
                      tone={bool(r.agreementInForce) ? "ok" : "warn"}
                      text={bool(r.agreementInForce) ? "In force" : "Not in force"}
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      <Hint>{str(rec(proc.data).yourRights)}</Hint>
    </div>
  );
}

/* ---------- guardians, training, incidents ---------- */
function PeopleTab() {
  const mine = useGet<unknown>(`${B}/guardians/mine`);
  const forG = useGet<unknown>(`${B}/guardians/for-guardian`);
  const train = useGet<unknown>(`${B}/training/mine`);
  const inc = useGet<unknown>(`${B}/incidents/mine`);
  const act = useAction(() => {
    mine.reload();
    train.reload();
  });
  const links = asArr<Rec>(mine.data, "links", "items");
  const kids = asArr<Rec>(forG.data, "links", "items");
  const mods = asArr<Rec>(train.data, "modules", "items");
  const incidents = asArr<Rec>(inc.data, "incidents", "items");
  const done = mods.filter((m) => bool(m.done)).length;
  return (
    <div className="space-y-4">
      <Notice msg={act.msg} err={act.err} />
      <Card title="Guardians linked to me">
        {links.length === 0 ? (
          <Hint>No guardian is linked to your record.</Hint>
        ) : (
          <ul className="divide-y divide-line">
            {links.map((l) => {
              const verified = !!l.verifiedAt;
              const revoked = !!l.revokedAt;
              return (
                <li
                  key={str(l.id)}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      {label(str(l.relationship))} · sees{" "}
                      {andList(asArr<string>(l.scopes).map((s) => label(s).toLowerCase()))}
                    </p>
                    <p className="text-xs text-ink/60">
                      {revoked
                        ? "Withdrawn"
                        : verified
                          ? `Verified, ends ${when(str(l.expiresAt))}`
                          : "Proposed, not active until the registry verifies it"}
                    </p>
                  </div>
                  {!revoked && (
                    <TwoStep
                      danger
                      label="Remove this link"
                      sure="Yes, remove"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/guardians/${encodeURIComponent(str(l.id))}/revoke`,
                          "POST",
                          undefined,
                          "Link removed.",
                        )
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {kids.length > 0 && (
        <Card title="Learners I am guardian for">
          <ul className="divide-y divide-line text-sm">
            {kids.map((k) => (
              <li key={str(k.studentUserId)} className="py-2">
                {label(str(k.relationship))} ·{" "}
                {andList(asArr<string>(k.scopes).map((s) => label(s).toLowerCase()))}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <SubHead
        title="Privacy training"
        hint={mods.length ? `${done} of ${mods.length} done` : undefined}
      />
      <Loaded q={train}>
        {() =>
          mods.length === 0 ? (
            <Empty>No privacy training is required of you.</Empty>
          ) : (
            <ul className="space-y-2">
              {mods.map((m) => (
                <li
                  key={str(m.code)}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">{first(m.title, m.code)}</p>
                    <p className="text-xs text-ink/60">Due {when(str(m.dueBy))}</p>
                  </div>
                  {bool(m.done) ? (
                    <Dot tone="ok" text="Done" />
                  ) : (
                    <span className="flex items-center gap-3">
                      {bool(m.overdue) && <Dot tone="danger" text="Overdue" />}
                      <TwoStep
                        label="I have completed this"
                        sure="Yes, I have"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/training/${encodeURIComponent(str(m.code))}/acknowledge`,
                            "POST",
                            undefined,
                            "Recorded.",
                          )
                        }
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <SubHead title="Data incidents I reported" />
      <Loaded q={inc}>
        {() =>
          incidents.length === 0 ? (
            <Empty>You have not reported any data incident.</Empty>
          ) : (
            <DataTable
              caption="Data incidents I reported"
              rows={incidents}
              rowKey={(r) => str(r.id)}
              pageSize={6}
              columns={[
                { key: "t", head: "Title", cell: (r) => str(r.title) },
                { key: "s", head: "Severity", cell: (r) => <ToneBadge text={str(r.severity)} /> },
                { key: "st", head: "Status", cell: (r) => <ToneBadge text={str(r.status)} /> },
                {
                  key: "at",
                  head: "Reported",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

export default function PrivacyCentre() {
  const [tab, setTab] = usePersisted("a58.privacy.tab", "choices");
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Privacy centre sections" />
      <TabPanel id={tab}>
        {tab === "choices" && <ChoicesTab />}
        {tab === "sharing" && <SharingTab />}
        {tab === "deletion" && <DeletionTab />}
        {tab === "ai" && <AiTab />}
        {tab === "notices" && <NoticesTab />}
        {tab === "people" && <PeopleTab />}
      </TabPanel>
    </div>
  );
}
