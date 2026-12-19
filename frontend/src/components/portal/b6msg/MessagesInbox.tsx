// B6 recipient inbox for broadcasts (alumni and employers) and the employer's conversations with the college.
// Routes called: GET /registry-b6-msg/inbox, /employer/threads, /employer/threads/:id; POST /inbox/:id/read, /employer/threads, /employer/threads/:id/messages
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, when, words } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { clip, useDo } from "../b6shared/b6kit";
import { apiFetch } from "../../../lib/api";
import { ThreadView } from "./CommsDeskScreen";

const BASE = "/registry-b6-msg";
type Inbox = {
  unread: number;
  items: {
    id: string;
    subject: string;
    body: string;
    purpose: string;
    sentAt: string;
    read: boolean;
  }[];
};
export default function MessagesInbox({ employer }: { employer?: boolean }) {
  const [tab, setTab] = useState(employer ? "threads" : "inbox");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages"
        intro={
          employer
            ? "Conversations with the college and notices sent to employers."
            : "News, events and opportunities from the college. Choose what you receive under Contact preferences."
        }
      />
      <Tabs
        label="Messages"
        value={tab}
        onChange={setTab}
        tabs={[
          ...(employer ? [{ id: "threads", label: "Conversations" }] : []),
          { id: "inbox", label: "Notices from the college" },
        ]}
      />
      <TabPanel id={tab}>{tab === "threads" ? <Conversations /> : <Notices />}</TabPanel>
    </div>
  );
}
function Notices() {
  const q = useGet<Inbox>(`${BASE}/inbox`);
  const [open, setOpen] = useState<string | null>(null);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-2">
          {d.items.length === 0 && <Empty>Nothing has been sent to you yet.</Empty>}
          {d.items.map((m) => (
            <Card
              key={m.id}
              title={m.subject}
              action={
                <span className="flex gap-2">
                  {!m.read && <ToneBadge text="New" tone="warn" />}
                  <ToneBadge text={words(m.purpose)} tone="neutral" />
                </span>
              }
            >
              <p className="text-xs text-ink/60">{when(m.sentAt)}</p>
              {open === m.id ? (
                <p className="mt-2 whitespace-pre-wrap text-sm">{m.body}</p>
              ) : (
                <p className="mt-1 text-sm text-ink/80">{clip(m.body)}</p>
              )}
              <div className="mt-2">
                <ActionButton
                  kind="plain"
                  onClick={() => {
                    setOpen(open === m.id ? null : m.id);
                    if (!m.read) void act.run(`${BASE}/inbox/${m.id}/read`, "POST", {}, "");
                  }}
                >
                  {open === m.id ? "Hide" : "Read"}
                </ActionButton>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Loaded>
  );
}
type Th = {
  employer: string;
  canWrite: boolean;
  items: {
    id: string;
    code: string;
    subject: string;
    status: string;
    lastMessageAt: string;
    preview: string;
    unread: number;
  }[];
};
function Conversations() {
  const q = useGet<Th>(`${BASE}/employer/threads`);
  const [sel, setSel] = useState<string | null>(null);
  const [nw, setNw] = useState(false);
  const pls = useGet<{ placements: { id: string; trainee: string }[] }>(
    "/registry-b6-emp/feedback/mine",
  );
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {d.canWrite && (
            <div className="flex justify-end">
              <ActionButton kind="plain" onClick={() => setNw(!nw)}>
                {nw ? "Close" : "Write to the college"}
              </ActionButton>
            </div>
          )}
          {nw && (
            <NewThread
              placements={pls.data?.placements ?? []}
              onDone={(id) => {
                setNw(false);
                q.reload();
                setSel(id);
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No conversations yet.</Empty>}
          <ul className="space-y-2">
            {d.items.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className="w-full border border-line p-3 text-left hover:border-navy"
                  onClick={() => setSel(sel === t.id ? null : t.id)}
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{t.subject}</span>
                    <span className="flex gap-2">
                      {t.unread > 0 && <ToneBadge text={`${t.unread} new`} tone="warn" />}
                      <ToneBadge
                        text={words(t.status)}
                        tone={t.status === "open" ? "ok" : "neutral"}
                      />
                    </span>
                  </span>
                  <span className="block text-xs text-ink/60">
                    {t.code} · {when(t.lastMessageAt)}
                  </span>
                  <span className="block text-sm text-ink/80">{clip(t.preview)}</span>
                </button>
                {sel === t.id && (
                  <ThreadView id={t.id} base={`${BASE}/employer/threads`} onChanged={q.reload} />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Loaded>
  );
}
function NewThread({
  placements,
  onDone,
}: {
  placements: { id: string; trainee: string }[];
  onDone: (id: string) => void;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pl, setPl] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Card title="New message to the college">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <Field label="Subject" value={subject} onChange={setSubject} max={200} />
      {placements.length > 0 && (
        <SelectField
          label="About a trainee (optional)"
          value={pl}
          blank="Not about one trainee"
          options={placements.map((p) => ({ id: p.id, label: p.trainee }))}
          onChange={setPl}
        />
      )}
      <Field label="Message" area value={body} onChange={setBody} max={4000} />
      <ActionButton
        busy={busy}
        disabled={subject.trim().length < 8 || body.trim().length < 20}
        why="A subject of 8+ and a message of 20+ characters."
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const r = await apiFetch<{ id: string }>(`${BASE}/employer/threads`, {
              method: "POST",
              body: JSON.stringify({ subject, body, placementId: pl || null }),
            });
            onDone(r.id);
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Send
      </ActionButton>
    </Card>
  );
}
