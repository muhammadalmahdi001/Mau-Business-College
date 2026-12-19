// B2 applicant journey (staff) — one applicant's whole file: overview, documents, requests, messages, offers, close.
// Routes called: GET /registry-b2-applicant/applications/:id/{file,documents,info-requests,messages,offers}, POST .../documents/:id/review (via /documents/:id/review),
//   POST /applications/:id/info-requests, POST /info-items/:id/review, POST /info-requests/:id/close, POST /applications/:id/messages, POST /applications/:id/close
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, Empty, Hint, ToneBadge } from "../ui57";
import { STATUS_WORDS, statusTone } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type File = {
  id: string;
  refNumber: string;
  fullName: string;
  email: string;
  phone: string;
  programme: string;
  studyMode: string;
  kcseIndex: string | null;
  kcseGrade: string | null;
  status: string;
  decisionNote: string | null;
  closed: string | null;
  counts: { offers: number; appeals: number; openRequests: number; pendingCorrections: number };
  events: {
    id: string;
    title: string;
    detail: string | null;
    visible: boolean;
    by: string;
    at: string;
  }[];
};
type DocRow = {
  category: string;
  label: string;
  status: string;
  documentId: string | null;
  fileName: string | null;
  reason: string | null;
};
type Docs = {
  rows: DocRow[];
  files: {
    id: string;
    category: string;
    originalName: string | null;
    uploadedAt: string;
    verified: boolean;
    fileUrl: string;
  }[];
};
type Req = {
  id: string;
  status: string;
  dueAt: string | null;
  overdue: boolean;
  raisedBy: string;
  items: {
    id: string;
    kind: string;
    label: string;
    status: string;
    response: string | null;
    responseDocumentId: string | null;
    reviewNote: string | null;
  }[];
};
type Msg = {
  id: string;
  direction: string;
  subject: string;
  body: string;
  createdAt: string;
  from: string;
  deliveredVia: string | null;
};
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "documents", label: "Documents" },
  { id: "requests", label: "Information requests" },
  { id: "messages", label: "Messages" },
  { id: "close", label: "Close" },
];
const DOC_WORDS: Record<string, string> = {
  missing: "Missing",
  received: "Needs a check",
  accepted: "Accepted",
  needs_replacement: "Replace",
};

export default function ApplicantFilePanel({ id }: { id: string }) {
  const [tab, setTab] = useState("overview");
  return (
    <div className="space-y-3">
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Applicant file" />
      {tab === "overview" && <Overview id={id} />}
      {tab === "documents" && <Documents id={id} />}
      {tab === "requests" && <Requests id={id} />}
      {tab === "messages" && <Messages id={id} />}
      {tab === "close" && <Close id={id} />}
    </div>
  );
}

function Overview({ id }: { id: string }) {
  const q = useGet<File>(`${BASE}/applications/${id}/file`, [id]);
  return (
    <Loaded q={q}>
      {(f) => (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg">{f.fullName}</h2>
            <ToneBadge
              text={f.closed ? "Closed" : (STATUS_WORDS[f.status] ?? f.status)}
              tone={f.closed ? "neutral" : statusTone(f.status)}
            />
          </div>
          <p className="text-sm text-ink/75">
            {f.refNumber} · {f.programme} · {f.studyMode.replace(/_/g, " ").toLowerCase()} ·{" "}
            {f.email} · {f.phone}
          </p>
          <p className="text-sm text-ink/75">
            KCSE {f.kcseGrade ?? "—"} (index {f.kcseIndex ?? "—"})
          </p>
          <FigureRow>
            <Figure
              label="Open requests"
              value={f.counts.openRequests}
              tone={f.counts.openRequests ? "warn" : "ok"}
            />
            <Figure
              label="Pending corrections"
              value={f.counts.pendingCorrections}
              tone={f.counts.pendingCorrections ? "warn" : "ok"}
            />
            <Figure label="Offers" value={f.counts.offers} />
            <Figure label="Appeals" value={f.counts.appeals} />
          </FigureRow>
          {f.decisionNote && <Banner title="Decision note">{f.decisionNote}</Banner>}
          <Card title="History">
            {f.events.length === 0 ? (
              <Empty>No recorded events yet.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {f.events.map((e) => (
                  <li key={e.id} className="py-2">
                    <p className="font-medium">
                      {e.title}
                      {!e.visible && (
                        <span className="ml-2 text-xs font-normal text-ink/55">(staff only)</span>
                      )}
                    </p>
                    {e.detail && <p className="text-ink/75">{e.detail}</p>}
                    <p className="text-xs text-ink/55">
                      {e.by} · {when(e.at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </Loaded>
  );
}

function Documents({ id }: { id: string }) {
  const q = useGet<Docs>(`${BASE}/applications/${id}/documents`, [id]);
  const [reason, setReason] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <Notice msg={act.msg} err={act.err} />
          {d.rows.map((r) => (
            <Card
              key={r.category}
              title={r.label}
              action={
                <ToneBadge
                  text={DOC_WORDS[r.status] ?? r.status}
                  tone={
                    r.status === "accepted"
                      ? "ok"
                      : r.status === "needs_replacement"
                        ? "danger"
                        : r.status === "missing"
                          ? "warn"
                          : "neutral"
                  }
                />
              }
            >
              {r.documentId ? (
                <div className="space-y-2 text-sm">
                  <p>{r.fileName ?? "Uploaded file"}</p>
                  {r.reason && <p className="text-red-700">Told the applicant: {r.reason}</p>}
                  <Field
                    label="If it must be replaced, say what is wrong"
                    value={reason[r.documentId] ?? ""}
                    onChange={(v) => setReason({ ...reason, [r.documentId!]: v })}
                    max={400}
                  />
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={act.busy}
                      className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                      onClick={() =>
                        void act.run(
                          `${BASE}/documents/${r.documentId}/review`,
                          "POST",
                          { status: "accepted" },
                          "Accepted.",
                        )
                      }
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={act.busy}
                      className="min-h-[44px] border border-red-700 px-4 text-red-700 disabled:opacity-50"
                      onClick={() =>
                        void act.run(
                          `${BASE}/documents/${r.documentId}/review`,
                          "POST",
                          { status: "needs_replacement", reason: reason[r.documentId!] ?? "" },
                          "The applicant was asked to replace it.",
                        )
                      }
                    >
                      Ask for a replacement
                    </button>
                  </div>
                </div>
              ) : (
                <Hint>Nothing uploaded yet.</Hint>
              )}
            </Card>
          ))}
        </div>
      )}
    </Loaded>
  );
}

function Requests({ id }: { id: string }) {
  const q = useGet<Req[]>(`${BASE}/applications/${id}/info-requests`, [id]);
  const [kind, setKind] = useState("document");
  const [label, setLabel] = useState("");
  const [items, setItems] = useState<{ kind: string; label: string }[]>([]);
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setItems([]);
    setLabel("");
    setNote("");
    setDue("");
    q.reload();
  });
  const rev = useAction(q.reload);
  return (
    <div className="space-y-4">
      <Card title="Ask the applicant for something">
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              Type
              <select
                className="input mt-1 block"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="document">A document</option>
                <option value="field">A detail</option>
                <option value="clarification">A clarification</option>
              </select>
            </label>
            <div className="min-w-[14rem] flex-1">
              <Field label="What do you need?" value={label} onChange={setLabel} max={200} />
            </div>
            <button
              type="button"
              disabled={label.trim().length < 3}
              className="min-h-[44px] border border-navy px-4 text-navy disabled:opacity-50"
              onClick={() => {
                setItems([...items, { kind, label }]);
                setLabel("");
              }}
            >
              Add to list
            </button>
          </div>
          {items.length > 0 && (
            <ul className="list-disc pl-5 text-sm">
              {items.map((i, n) => (
                <li key={n}>
                  {i.label} ({i.kind})
                </li>
              ))}
            </ul>
          )}
          <Field label="Reply by" type="date" value={due} onChange={setDue} />
          <Field
            label="Note to the applicant (optional)"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={1000}
          />
          <button
            type="button"
            disabled={act.busy || items.length === 0}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/applications/${id}/info-requests`,
                "POST",
                { items, note, dueAt: due ? new Date(`${due}T23:59:00`).toISOString() : undefined },
                "Request sent to the applicant.",
              )
            }
          >
            {act.busy ? "Sending…" : "Send request"}
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Notice msg={rev.msg} err={rev.err} />
      <Loaded q={q} empty={<Empty>No requests yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No requests yet.</Empty>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => (
                <Card
                  key={r.id}
                  title={`${r.dueAt ? `Due ${day(r.dueAt)}` : "No due date"} · raised by ${r.raisedBy}`}
                  action={
                    <ToneBadge
                      text={r.overdue ? "Overdue" : r.status}
                      tone={r.overdue ? "danger" : r.status === "closed" ? "ok" : "warn"}
                    />
                  }
                >
                  <ul className="divide-y divide-line text-sm">
                    {r.items.map((i) => (
                      <li key={i.id} className="space-y-1 py-2">
                        <p className="font-medium">
                          {i.label}{" "}
                          <span className="text-xs font-normal text-ink/60">· {i.status}</span>
                        </p>
                        {i.response && <p>Answer: {i.response}</p>}
                        {i.responseDocumentId && <p>The applicant attached a document.</p>}
                        {i.status === "answered" && (
                          <div className="flex flex-wrap gap-3">
                            <button
                              type="button"
                              className="min-h-[44px] bg-navy px-4 text-white"
                              onClick={() =>
                                void rev.run(
                                  `${BASE}/info-items/${i.id}/review`,
                                  "POST",
                                  { accept: true },
                                  "Accepted.",
                                )
                              }
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="min-h-[44px] border border-red-700 px-4 text-red-700"
                              onClick={() => {
                                const n = window.prompt("What is still missing?");
                                if (n)
                                  void rev.run(
                                    `${BASE}/info-items/${i.id}/review`,
                                    "POST",
                                    { accept: false, note: n },
                                    "Sent back to the applicant.",
                                  );
                              }}
                            >
                              Ask again
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                  {r.status !== "closed" && r.status !== "cancelled" && (
                    <div className="mt-2">
                      <TwoStep
                        label="Mark this request complete"
                        sure="Yes, complete"
                        disabled={rev.busy}
                        onYes={() =>
                          void rev.run(
                            `${BASE}/info-requests/${r.id}/close`,
                            "POST",
                            undefined,
                            "Request closed.",
                          )
                        }
                      />
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function Messages({ id }: { id: string }) {
  const q = useGet<Msg[]>(`${BASE}/applications/${id}/messages`, [id]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const act = useAction(() => {
    setSubject("");
    setBody("");
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Loaded q={q} empty={<Empty>No messages yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No messages yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((m) => (
                <li
                  key={m.id}
                  className={`border p-3 text-sm ${m.direction === "inbound" ? "border-gold/60 bg-gold/5" : "border-line bg-white"}`}
                >
                  <p className="text-xs text-ink/60">
                    {m.from} · {when(m.createdAt)}
                    {m.deliveredVia ? ` · sent by ${m.deliveredVia.replace(/,/g, ", ")}` : ""}
                  </p>
                  <p className="font-medium">{m.subject}</p>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Card title="Send a message">
        <div className="space-y-2">
          <Field label="Subject" value={subject} onChange={setSubject} max={150} />
          <Field label="Message" value={body} onChange={setBody} area rows={3} max={4000} />
          <Hint>
            It goes to the applicant's portal inbox and, if they allow it, by e-mail or SMS.
          </Hint>
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/applications/${id}/messages`,
                "POST",
                { subject, body },
                "Message sent.",
              )
            }
          >
            Send
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
    </div>
  );
}

function Close({ id }: { id: string }) {
  const [kind, setKind] = useState("closed_by_staff");
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <Card title="Close this application">
      <div className="space-y-2">
        <Hint>
          Closing cancels any live offer and open request and tells the applicant. Records are kept
          for 12 months, then flagged for review. Nothing is deleted.
        </Hint>
        <label className="block text-sm">
          Why is it closing?
          <select
            className="input mt-1 block"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="closed_by_staff">Closed by admissions</option>
            <option value="withdrawn_by_applicant">Applicant asked to withdraw</option>
          </select>
        </label>
        <Field label="Reason" value={reason} onChange={setReason} area rows={2} max={400} />
        <TwoStep
          label="Close the application"
          sure="Yes, close it"
          danger
          disabled={act.busy || reason.trim().length < 5}
          onYes={() =>
            void act.run(
              `${BASE}/applications/${id}/close`,
              "POST",
              { kind, reason },
              "Application closed and the applicant told.",
            )
          }
        />
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
