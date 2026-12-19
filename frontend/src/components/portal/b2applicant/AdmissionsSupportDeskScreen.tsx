// B2 APP-012 (staff) — applicant help desk with first-response targets, plus applicant messages nobody has answered yet.
// Routes called: GET /registry-b2-applicant/support/desk, POST /support/:id/reply, POST /support/:id/close, GET /messages/unanswered
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Req = {
  id: string;
  subject: string;
  category: string;
  status: string;
  applicant: string;
  assignedTo: string | null;
  createdAt: string;
  sla: { state: string; hoursLeft: number };
  messages: { id: string; fromStaff: boolean; body: string; at: string }[];
};
type Inb = {
  id: string;
  refNumber: string;
  applicant: string;
  subject: string;
  body: string;
  createdAt: string;
};
const SLA: Record<string, { text: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  met: { text: "Answered in time", tone: "ok" },
  ok: { text: "On time", tone: "neutral" },
  due_soon: { text: "Reply soon", tone: "warn" },
  breached: { text: "Late", tone: "danger" },
};

export default function AdmissionsSupportDeskScreen() {
  const [tab, setTab] = useState("help");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Applicant help desk"
        intro="Questions applicants have asked. Aim to reply within 48 hours."
      />
      <Tabs
        tabs={[
          { id: "help", label: "Help requests" },
          { id: "inbox", label: "Unanswered messages" },
        ]}
        value={tab}
        onChange={setTab}
        label="Desk"
      />
      {tab === "help" ? <Help /> : <Unanswered />}
    </div>
  );
}

function Help() {
  const q = useGet<Req[]>(`${BASE}/support/desk`);
  return (
    <Loaded q={q} empty={<Empty>No open questions.</Empty>}>
      {(rows) => (
        <div className="space-y-3">
          <FigureRow>
            <Figure label="Open" value={rows.length} />
            <Figure
              label="Late"
              value={rows.filter((r) => r.sla.state === "breached").length}
              tone={rows.some((r) => r.sla.state === "breached") ? "danger" : "ok"}
            />
            <Figure
              label="Reply soon"
              value={rows.filter((r) => r.sla.state === "due_soon").length}
              tone="warn"
            />
          </FigureRow>
          {rows.length === 0 ? (
            <Empty>No open questions.</Empty>
          ) : (
            rows.map((r) => <Thread key={r.id} req={r} onDone={q.reload} />)
          )}
        </div>
      )}
    </Loaded>
  );
}

function Thread({ req, onDone }: { req: Req; onDone: () => void }) {
  const [text, setText] = useState("");
  const act = useAction(() => {
    setText("");
    onDone();
  });
  const s = SLA[req.sla.state] ?? SLA.ok;
  return (
    <Card
      title={`${req.subject} · ${req.applicant}`}
      tone={req.sla.state === "breached" ? "danger" : undefined}
      action={<ToneBadge text={s.text} tone={s.tone} />}
    >
      <p className="text-xs text-ink/60">
        {req.category} · asked {when(req.createdAt)}
        {req.assignedTo ? ` · ${req.assignedTo}` : ""}
      </p>
      <ul className="mt-2 space-y-2 text-sm">
        {req.messages.map((m) => (
          <li
            key={m.id}
            className={`border p-2 ${m.fromStaff ? "border-navy/30 bg-navy/5" : "border-line"}`}
          >
            <p className="text-xs text-ink/60">
              {m.fromStaff ? "Staff" : "Applicant"} · {when(m.at)}
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-2">
        <Field label="Your reply" value={text} onChange={setText} area rows={2} max={3000} />
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            disabled={act.busy || text.trim().length < 2}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(`${BASE}/support/${req.id}/reply`, "POST", { body: text }, "Reply sent.")
            }
          >
            Send reply
          </button>
          <TwoStep
            label="Close without replying"
            sure="Yes, close"
            onYes={() =>
              void act.run(`${BASE}/support/${req.id}/close`, "POST", undefined, "Closed.")
            }
          />
        </div>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Unanswered() {
  const q = useGet<Inb[]>(`${BASE}/messages/unanswered`);
  return (
    <Loaded q={q} empty={<Empty>Every applicant message has been answered.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Every applicant message has been answered.</Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((m) => (
              <li key={m.id} className="border border-line bg-white p-3 text-sm">
                <p className="font-medium">
                  {m.applicant} · {m.refNumber}
                </p>
                <p className="text-xs text-ink/60">
                  {m.subject} · {when(m.createdAt)}
                </p>
                <p className="whitespace-pre-wrap">{m.body}</p>
                <p className="mt-1 text-xs text-ink/65">
                  Reply from the applicant's file on the Admissions journey desk.
                </p>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
