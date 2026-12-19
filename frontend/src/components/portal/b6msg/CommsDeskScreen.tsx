// B6 ALU-006 alumni communications and EMP-009 employer communication (staff side).
// Routes called: GET /registry-b6-msg/comms/options, /broadcasts, /broadcasts/:id, /college/threads, /college/threads/:id, /college/employer-choices;
// POST /comms/preview, /broadcasts, /broadcasts/:id/submit|approve|return|cancel|send, /college/threads, /college/threads/:id/messages|close; PUT /broadcasts/:id
import { useEffect, useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, ReasonAction, Ticks, useDo, clip } from "../b6shared/b6kit";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b6-msg";
type Opts = {
  audiences: { id: string; label: string }[];
  purposes: { id: string; label: string; needsApproval: boolean }[];
  approvalFrom: number;
  programmes: { id: string; name: string }[];
  sectors: string[];
  years: number[];
  canSend: boolean;
  canApprove: boolean;
};
type Seg = { graduationYears: number[]; programmeIds: string[]; sectors: string[] };
type BC = {
  id: string;
  code: string;
  audience: string;
  purpose: string;
  subject: string;
  body: string;
  segment: Partial<Seg>;
  status: string;
  createdBy: string;
  approvedBy: string;
  rejectedNote: string | null;
  sentAt: string | null;
  recipientCount: number;
  skippedCount: number;
  createdAt: string;
};
type Detail = BC & {
  delivered: number;
  read: number;
  skipped: { reason: string | null; count: number }[];
};
type Preview = {
  total: number;
  willReceive: number;
  skipped: number;
  reasons: Record<string, number>;
  needsApproval: boolean;
};
const REASON: Record<string, string> = {
  opted_out: "chose not to get this topic",
  quiet_period: "paused messages for now",
  no_channel: "switched every channel off",
};

export default function CommsDeskScreen() {
  const opts = useGet<Opts>(`${BASE}/comms/options`);
  const [tab, setTab] = useState("broadcasts");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Alumni and employer communications"
        intro="Write to alumni or employers, with preferences respected automatically, and keep conversations with employers in one place."
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Communications"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "broadcasts", label: "Broadcasts" },
                { id: "write", label: "Write a broadcast" },
                { id: "threads", label: "Employer conversations" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "broadcasts" ? (
                <Broadcasts o={o} />
              ) : tab === "write" ? (
                <Write o={o} onDone={() => setTab("broadcasts")} />
              ) : (
                <Threads />
              )}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}

function Broadcasts({ o }: { o: Opts }) {
  const q = useGet<{ items: BC[]; tally: Record<string, number> }>(`${BASE}/broadcasts`);
  const act = useDo(q.reload);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {act.view}
      <Loaded q={q}>
        {(d) => {
          const cols: Column<BC>[] = [
            {
              key: "c",
              head: "Broadcast",
              cell: (b) => (
                <button
                  type="button"
                  className="min-h-[44px] text-left underline"
                  onClick={() => setOpen(open === b.id ? null : b.id)}
                >
                  {b.subject}
                  <br />
                  <span className="text-xs no-underline">
                    {b.code} · {words(b.audience)} ·{" "}
                    {o.purposes.find((p) => p.id === b.purpose)?.label}
                  </span>
                </button>
              ),
              sort: (b) => b.subject,
            },
            {
              key: "s",
              head: "Status",
              cell: (b) => <ToneBadge text={words(b.status)} tone={tone(b.status)} />,
              sort: (b) => b.status,
            },
            {
              key: "w",
              head: "Reached",
              cell: (b) =>
                b.status === "sent" ? `${b.recipientCount} (${b.skippedCount} skipped)` : "—",
            },
            { key: "d", head: "Created", cell: (b) => when(b.createdAt), sort: (b) => b.createdAt },
          ];
          const cur = d.items.find((b) => b.id === open);
          return (
            <>
              <FigureRow>
                <Figure label="Drafts" value={d.tally.drafts} />
                <Figure
                  label="Waiting for approval"
                  value={d.tally.awaiting}
                  tone={d.tally.awaiting ? "warn" : undefined}
                />
                <Figure label="Approved, not sent" value={d.tally.approved} />
                <Figure label="Sent" value={d.tally.sent} />
              </FigureRow>
              <DataTable
                caption="Broadcasts"
                columns={cols}
                rows={d.items}
                rowKey={(b) => b.id}
                empty="Nothing written yet."
                initialSort={{ key: "d", dir: -1 }}
              />
              {cur && <BroadcastCard b={cur} o={o} act={act} />}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
function BroadcastCard({ b, o, act }: { b: BC; o: Opts; act: ReturnType<typeof useDo> }) {
  const det = useGet<Detail>(b.status === "sent" ? `${BASE}/broadcasts/${b.id}` : null);
  const call = (p: string, ok: string, body: unknown = {}) =>
    void act.run(`${BASE}/broadcasts/${b.id}/${p}`, "POST", body, ok);
  return (
    <Item
      title={b.subject}
      sub={`Written by ${b.createdBy}`}
      badges={<ToneBadge text={words(b.status)} tone={tone(b.status)} />}
      actions={
        <>
          {b.status === "draft" && o.canSend && (
            <ActionButton busy={act.busy} onClick={() => call("submit", "Submitted.")}>
              Submit
            </ActionButton>
          )}
          {b.status === "pending_approval" && o.canApprove && (
            <ActionButton busy={act.busy} onClick={() => call("approve", "Approved.")}>
              Approve
            </ActionButton>
          )}
          {b.status === "pending_approval" && o.canApprove && (
            <ReasonAction
              label="Return for changes"
              placeholder="What should change?"
              busy={act.busy}
              onGo={(n) => call("return", "Returned to the author.", { note: n })}
            />
          )}
          {b.status === "approved" && o.canSend && (
            <TwoStep
              label="Send now"
              sure="Yes, send it to everyone eligible"
              onYes={() => call("send", "Sent.")}
            />
          )}
          {["draft", "pending_approval", "approved"].includes(b.status) && o.canSend && (
            <TwoStep
              danger
              label="Cancel"
              sure="Yes, cancel"
              onYes={() => call("cancel", "Cancelled.")}
            />
          )}
        </>
      }
    >
      <p className="whitespace-pre-wrap">{b.body}</p>
      {b.rejectedNote && (
        <Banner tone="warn" title="Returned">
          {b.rejectedNote}
        </Banner>
      )}
      {det.data && (
        <div className="text-sm">
          <p>
            {det.data.delivered} delivered, {det.data.read} read.{" "}
            {det.data.skipped
              .map(
                (s) => `${s.count} skipped because they ${REASON[s.reason ?? ""] ?? "opted out"}`,
              )
              .join("; ")}
            .
          </p>
        </div>
      )}
    </Item>
  );
}

function Write({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [audience, setAudience] = useState("alumni");
  const [purpose, setPurpose] = useState("newsletter");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [seg, setSeg] = useState<Seg>({ graduationYears: [], programmeIds: [], sectors: [] });
  const [pv, setPv] = useState<Preview | null>(null);
  const [pvErr, setPvErr] = useState("");
  const act = useDo(onDone);
  const purposes = o.purposes.filter(
    (p) => audience === "alumni" || !["fundraising", "survey"].includes(p.id),
  );
  useEffect(() => {
    let live = true;
    setPvErr("");
    apiFetch<Preview>(`${BASE}/comms/preview`, {
      method: "POST",
      body: JSON.stringify({
        audience,
        purpose,
        segment:
          audience === "alumni"
            ? { graduationYears: seg.graduationYears, programmeIds: seg.programmeIds }
            : { sectors: seg.sectors },
      }),
    })
      .then((r) => live && setPv(r))
      .catch((e) => live && setPvErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [audience, purpose, seg]);
  const why =
    subject.trim().length < 8
      ? "Write a subject of at least 8 characters."
      : body.trim().length < 40
        ? "Write the message in at least 40 characters."
        : pv && pv.total === 0
          ? "Nobody matches these choices."
          : "";
  return (
    <div className="space-y-4">
      {act.view}
      <Card title="Who and why">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="To"
            value={audience}
            options={o.audiences}
            onChange={(v) => {
              setAudience(v);
              setPurpose("newsletter");
            }}
          />
          <SelectField
            label="About"
            value={purpose}
            options={purposes.map((p) => ({ id: p.id, label: p.label }))}
            onChange={setPurpose}
            hint={
              o.purposes.find((p) => p.id === purpose)?.needsApproval
                ? "This kind always needs approval by a second person."
                : undefined
            }
          />
        </div>
        {audience === "alumni" ? (
          <>
            <Ticks
              label="Graduation years"
              hint="Leave empty for every year."
              options={o.years.map((y) => ({ id: String(y), label: String(y) }))}
              value={seg.graduationYears.map(String)}
              onChange={(v) => setSeg({ ...seg, graduationYears: v.map(Number) })}
            />
            <Ticks
              label="Programmes"
              options={o.programmes.map((p) => ({ id: p.id, label: p.name }))}
              value={seg.programmeIds}
              onChange={(v) => setSeg({ ...seg, programmeIds: v })}
            />
          </>
        ) : (
          <Ticks
            label="Sectors"
            hint="Leave empty for every employer."
            options={o.sectors.map((s) => ({ id: s, label: s }))}
            value={seg.sectors}
            onChange={(v) => setSeg({ ...seg, sectors: v })}
          />
        )}
        {pvErr && (
          <p role="alert" className="text-sm text-red-700">
            {pvErr}
          </p>
        )}
        {pv && (
          <Banner
            tone={pv.skipped ? "warn" : "ok"}
            title={`${pv.total} people match; ${pv.willReceive} will receive it`}
          >
            {pv.skipped > 0
              ? Object.entries(pv.reasons)
                  .map(([k, n]) => `${n} ${REASON[k] ?? k}`)
                  .join("; ") + ". They are skipped automatically."
              : "Nobody in this group has opted out."}
            {pv.needsApproval
              ? ` A second person must approve it (always for this purpose, or when ${o.approvalFrom} or more people are reached).`
              : ""}
          </Banner>
        )}
      </Card>
      <Card title="The message">
        <Field label="Subject" value={subject} onChange={setSubject} max={120} />
        <Field
          label="Message"
          area
          rows={8}
          value={body}
          onChange={setBody}
          max={5000}
          hint="Do not put phone numbers or email addresses in it: it goes to many people."
        />
      </Card>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/broadcasts`,
            "POST",
            {
              audience,
              purpose,
              subject,
              body,
              segment:
                audience === "alumni"
                  ? { graduationYears: seg.graduationYears, programmeIds: seg.programmeIds }
                  : { sectors: seg.sectors },
            },
            "Saved as a draft. Submit it from the list.",
          )
        }
      >
        Save as draft
      </ActionButton>
    </div>
  );
}

type TL = {
  items: {
    id: string;
    code: string;
    subject: string;
    employer: string;
    status: string;
    lastMessageAt: string;
    preview: string;
    unread: number;
    clock: { waiting: boolean; days: number; late: boolean };
  }[];
  tally: { open: number; waitingForCollege: number; late: number };
};
type Msgs = {
  thread: {
    id: string;
    code: string;
    subject: string;
    status: string;
    employer: string;
    about: string | null;
  };
  messages: { id: string; side: string; author: string; body: string; at: string; mine: boolean }[];
};
function Threads() {
  const q = useGet<TL>(`${BASE}/college/threads`);
  const [sel, setSel] = useState<string | null>(null);
  const [start, setStart] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <ActionButton kind="plain" onClick={() => setStart(!start)}>
          {start ? "Close" : "Start a conversation"}
        </ActionButton>
      </div>
      {start && (
        <StartThread
          onDone={(id) => {
            setStart(false);
            q.reload();
            setSel(id);
          }}
        />
      )}
      <Loaded q={q}>
        {(d) => (
          <>
            <FigureRow>
              <Figure label="Open" value={d.tally.open} />
              <Figure
                label="Waiting for the college"
                value={d.tally.waitingForCollege}
                tone={d.tally.waitingForCollege ? "warn" : undefined}
              />
              <Figure
                label="Waiting over 3 working days"
                value={d.tally.late}
                tone={d.tally.late ? "danger" : undefined}
              />
            </FigureRow>
            {d.items.length === 0 && <Empty>No conversations yet.</Empty>}
            <ul className="space-y-2">
              {d.items.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSel(sel === t.id ? null : t.id)}
                    className="w-full border border-line p-3 text-left hover:border-navy"
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{t.subject}</span>
                      <span className="flex gap-2">
                        {t.unread > 0 && <ToneBadge text={`${t.unread} new`} tone="warn" />}
                        {t.clock.late && <ToneBadge text="Late" tone="danger" />}
                        <ToneBadge
                          text={words(t.status)}
                          tone={t.status === "open" ? "ok" : "neutral"}
                        />
                      </span>
                    </span>
                    <span className="block text-xs text-ink/60">
                      {t.employer} · {t.code} · {when(t.lastMessageAt)}
                    </span>
                    <span className="block text-sm text-ink/80">{clip(t.preview)}</span>
                  </button>
                  {sel === t.id && (
                    <ThreadView
                      id={t.id}
                      base={`${BASE}/college/threads`}
                      onChanged={q.reload}
                      college
                    />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </div>
  );
}
function StartThread({ onDone }: { onDone: (id: string) => void }) {
  const ch = useGet<{ id: string; name: string; placements: { id: string; label: string }[] }[]>(
    `${BASE}/college/employer-choices`,
  );
  const [emp, setEmp] = useState("");
  const [pl, setPl] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cur = ch.data?.find((e) => e.id === emp);
  const send = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await apiFetch<{ id: string }>(`${BASE}/college/threads`, {
        method: "POST",
        body: JSON.stringify({ employerId: emp, placementId: pl || null, subject, body }),
      });
      onDone(r.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="New conversation">
      <Loaded q={ch}>
        {(list) => (
          <div className="space-y-3">
            {err && (
              <p role="alert" className="text-sm text-red-700">
                {err}
              </p>
            )}
            <SelectField
              label="Employer"
              value={emp}
              blank="Choose an employer"
              options={list.map((e) => ({ id: e.id, label: e.name }))}
              onChange={(v) => {
                setEmp(v);
                setPl("");
              }}
            />
            {cur && cur.placements.length > 0 && (
              <SelectField
                label="About a trainee (optional)"
                value={pl}
                blank="Not about one trainee"
                options={cur.placements.map((p) => ({ id: p.id, label: p.label }))}
                onChange={setPl}
                hint="If you choose a trainee, only the employer's managers and that trainee's supervisor can read it."
              />
            )}
            <Field label="Subject" value={subject} onChange={setSubject} max={200} />
            <Field label="Message" area value={body} onChange={setBody} max={4000} />
            <ActionButton
              busy={busy}
              disabled={!emp || subject.trim().length < 8 || body.trim().length < 20}
              why="Choose an employer, a subject of 8+ characters and a message of 20+."
              onClick={() => void send()}
            >
              Send
            </ActionButton>
          </div>
        )}
      </Loaded>
    </Card>
  );
}
export function ThreadView({
  id,
  base,
  onChanged,
  college,
}: {
  id: string;
  base: string;
  onChanged: () => void;
  college?: boolean;
}) {
  const q = useGet<Msgs>(`${base}/${id}`);
  const [t, setT] = useState("");
  const act = useDo(() => {
    setT("");
    q.reload();
    onChanged();
  });
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3 border border-t-0 border-line bg-white p-3">
          <p className="text-xs text-ink/60">
            {d.thread.employer}
            {d.thread.about ? ` · about ${d.thread.about}` : ""}
          </p>
          <ol className="space-y-2">
            {d.messages.map((m) => (
              <li
                key={m.id}
                className={`max-w-[85%] border p-2 text-sm ${m.mine ? "ml-auto border-navy/40 bg-navy/5" : "border-line"}`}
              >
                <p className="text-xs text-ink/60">
                  {m.author} · {when(m.at)}
                </p>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </li>
            ))}
          </ol>
          {d.thread.status === "open" ? (
            <div className="space-y-2">
              {act.view}
              <Field label="Reply" area value={t} onChange={setT} max={4000} />
              <div className="flex flex-wrap items-center gap-3">
                <ActionButton
                  busy={act.busy}
                  disabled={t.trim().length < 2}
                  why="Write a reply."
                  onClick={() =>
                    void act.run(`${base}/${id}/messages`, "POST", { body: t }, "Sent.")
                  }
                >
                  Send reply
                </ActionButton>
                {college && (
                  <TwoStep
                    label="Close conversation"
                    sure="Yes, close it"
                    onYes={() => void act.run(`${base}/${id}/close`, "POST", {}, "Closed.")}
                  />
                )}
              </div>
            </div>
          ) : (
            <Hint>This conversation is closed.</Hint>
          )}
        </div>
      )}
    </Loaded>
  );
}
