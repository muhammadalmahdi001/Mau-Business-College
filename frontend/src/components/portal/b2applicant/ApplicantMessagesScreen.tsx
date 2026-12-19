// B2 APP-009 — everything admissions has sent about the application, and a way to write back.
// Routes called: GET /registry-b2-applicant/me/applications/:id/messages, POST /registry-b2-applicant/me/messages/:id/read,
//   POST /registry-b2-applicant/me/applications/:id/messages
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { apiFetch } from "../../../lib/api";
import { WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Msg = {
  id: string;
  direction: string;
  subject: string;
  body: string;
  createdAt: string;
  read: boolean;
};

export default function ApplicantMessagesScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages from admissions"
        intro="Every message about your application is kept here, even if you switched off e-mail."
      />
      <WithApplication>
        {(app, reloadAll) => <Inbox id={app.id} onChanged={reloadAll} />}
      </WithApplication>
    </div>
  );
}

function Inbox({ id, onChanged }: { id: string; onChanged: () => void }) {
  const q = useGet<Msg[]>(`${BASE}/me/applications/${id}/messages`, [id]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const act = useAction(() => {
    setSubject("");
    setBody("");
    q.reload();
  });
  const [open, setOpen] = useState("");
  async function show(m: Msg) {
    setOpen(open === m.id ? "" : m.id);
    if (!m.read) {
      await apiFetch(`${BASE}/me/messages/${m.id}/read`, { method: "POST" }).catch(() => null);
      q.reload();
      onChanged();
    }
  }
  return (
    <div className="space-y-4">
      <Loaded q={q} empty={<Empty>No messages yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No messages yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((m) => (
                <li key={m.id} className="border border-line bg-white">
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 p-3 text-left text-sm"
                    aria-expanded={open === m.id}
                    onClick={() => void show(m)}
                  >
                    <span>
                      <span className={m.read ? "" : "font-semibold"}>
                        {m.direction === "inbound" ? "You: " : ""}
                        {m.subject}
                      </span>
                      <span className="block text-xs text-ink/60">{when(m.createdAt)}</span>
                    </span>
                    {!m.read && <ToneBadge text="New" tone="warn" />}
                  </button>
                  {open === m.id && (
                    <p className="whitespace-pre-wrap border-t border-line p-3 text-sm">{m.body}</p>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Card title="Write to admissions">
        <div className="space-y-2">
          <Field label="Subject" value={subject} onChange={setSubject} max={150} />
          <Field label="Your message" value={body} onChange={setBody} area rows={4} max={3000} />
          <button
            type="button"
            disabled={act.busy || body.trim().length < 2}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/me/applications/${id}/messages`,
                "POST",
                { subject, body },
                "Message sent.",
              )
            }
          >
            {act.busy ? "Sending…" : "Send"}
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
    </div>
  );
}
