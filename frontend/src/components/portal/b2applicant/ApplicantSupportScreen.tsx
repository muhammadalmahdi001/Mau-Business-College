// B2 APP-012 — ask the admissions help desk a question and follow the answer.
// Routes called: GET /registry-b2-applicant/support/categories, GET/POST /registry-b2-applicant/me/support,
//   POST /registry-b2-applicant/me/support/:id/reply, POST /registry-b2-applicant/me/support/:id/close
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Cat = { id: string; label: string };
type Req = {
  id: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  messages: { id: string; fromStaff: boolean; body: string; at: string }[];
};
const WORDS: Record<string, string> = {
  open: "Waiting for admissions",
  in_progress: "Being worked on",
  answered: "Answered",
  closed: "Closed",
};

export default function ApplicantSupportScreen() {
  const cats = useGet<Cat[]>(`${BASE}/support/categories`);
  const list = useGet<Req[]>(`${BASE}/me/support`);
  const [category, setCategory] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const act = useAction(() => {
    setSubject("");
    setBody("");
    list.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Help from admissions"
        intro="Ask a question. We aim to reply within two working days."
      />
      <Card title="Ask a question">
        <div className="space-y-2">
          <Loaded q={cats}>
            {(c) => (
              <label className="block text-sm font-medium">
                What is it about?
                <select
                  className="input mt-1 w-full"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Choose one</option>
                  {c.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </Loaded>
          <Field label="Title" value={subject} onChange={setSubject} max={150} />
          <Field label="Tell us more" value={body} onChange={setBody} area rows={4} max={3000} />
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/me/support`,
                "POST",
                { category, subject, body },
                "Your question was sent.",
              )
            }
          >
            {act.busy ? "Sending…" : "Send"}
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={list} empty={<Empty>You have not asked anything yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>You have not asked anything yet.</Empty>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => (
                <Thread key={r.id} req={r} onDone={list.reload} />
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function Thread({ req, onDone }: { req: Req; onDone: () => void }) {
  const [text, setText] = useState("");
  const act = useAction(() => {
    setText("");
    onDone();
  });
  return (
    <Card
      title={req.subject}
      action={
        <ToneBadge
          text={WORDS[req.status] ?? req.status}
          tone={req.status === "answered" ? "ok" : "neutral"}
        />
      }
    >
      <ul className="space-y-2 text-sm">
        {req.messages.map((m) => (
          <li
            key={m.id}
            className={`border p-2 ${m.fromStaff ? "border-navy/30 bg-navy/5" : "border-line"}`}
          >
            <p className="text-xs text-ink/60">
              {m.fromStaff ? "Admissions" : "You"} · {when(m.at)}
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ul>
      {req.status !== "closed" && (
        <div className="mt-3 space-y-2">
          <Field label="Reply" value={text} onChange={setText} area rows={2} max={3000} />
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={act.busy || text.trim().length < 2}
              className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
              onClick={() =>
                void act.run(
                  `${BASE}/me/support/${req.id}/reply`,
                  "POST",
                  { body: text },
                  "Reply sent.",
                )
              }
            >
              Send reply
            </button>
            <TwoStep
              label="My question is answered: close it"
              sure="Yes, close"
              onYes={() =>
                void act.run(`${BASE}/me/support/${req.id}/close`, "POST", undefined, "Closed.")
              }
            />
          </div>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
      {req.status === "closed" && (
        <Hint>This question is closed. Ask a new one if you need more help.</Hint>
      )}
    </Card>
  );
}
