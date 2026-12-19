// B9 STD-016/032/033/034, ALU-002/003, CAR-001/008 — students and alumni ask the college for things and follow each request; career events and outcome reporting.
// Routes called: GET /registry-b9-desk/requests/catalogue, /requests/mine, /requests/:id; POST /requests, /requests/:id/cancel, /requests/:id/respond;
//   GET /career/events; POST /career/events/:id/rsvp, /career/events/:id/unrsvp; GET/POST /career/outcomes
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when, words } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone } from "./b9ui";

const BASE = "/registry-b9-desk";
type Field = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  choices?: { id: string; label: string }[];
  min?: number;
  max?: number;
};
type Cat = { mayAsk: { id: string; label: string; blurb: string; fields: Field[] }[] };
type Mine = {
  id: string;
  refNo: string;
  kindLabel: string;
  subject: string;
  status: string;
  statusText: string;
  handler: string;
  decisionNote: string;
  updatedAt: string;
  moves: string[];
};
type Detail = Mine & {
  details: Record<string, unknown>;
  timeline: { id: string; action: string; note: string; by: string; at: string }[];
};
type Ev = {
  id: string;
  title: string;
  kind: string;
  venue: string;
  startsAt: string;
  capacity: number | null;
  status: string;
  going: number;
  full: boolean;
  iAmGoing: boolean;
};
type Outcome = {
  id: string;
  outcome: string;
  employer: string | null;
  jobTitle: string | null;
  verified: boolean;
};

function NewRequest({ cat, onSent }: { cat: Cat; onSent: () => void }) {
  const [kind, setKind] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const act = useAction(() => {
    setVals({});
    onSent();
  });
  const k = cat.mayAsk.find((x) => x.id === kind);
  const missing =
    k?.fields.filter((f) => f.required && !(vals[f.key] ?? "").trim()).map((f) => f.label) ?? [];
  const submit = () => {
    const details: Record<string, unknown> = {};
    k!.fields.forEach((f) => {
      const v = (vals[f.key] ?? "").trim();
      if (v) details[f.key] = f.type === "number" ? Number(v) : v;
    });
    void act.run(
      `${BASE}/requests`,
      "POST",
      { kind, details },
      "Request sent. You can follow it under My requests.",
    );
  };
  return (
    <Card title="Ask for something">
      <div className="space-y-3">
        <SelectField
          label="What do you need?"
          value={kind}
          onChange={(v) => {
            setKind(v);
            setVals({});
            act.clear();
          }}
          blank="Choose…"
          options={cat.mayAsk.map((x) => ({ id: x.id, label: x.label }))}
        />
        {k && <p className="text-sm text-ink/70">{k.blurb}</p>}
        {k?.fields.map((f) =>
          f.type === "choice" ? (
            <SelectField
              key={f.key}
              label={f.label}
              value={vals[f.key] ?? ""}
              onChange={(v) => setVals({ ...vals, [f.key]: v })}
              blank="Choose…"
              options={f.choices ?? []}
            />
          ) : f.type === "longtext" ? (
            <TextArea
              key={f.key}
              label={f.label}
              value={vals[f.key] ?? ""}
              onChange={(v) => setVals({ ...vals, [f.key]: v })}
            />
          ) : (
            <TextBox
              key={f.key}
              label={f.label}
              type={f.type === "number" ? "number" : f.type === "email" ? "email" : "text"}
              value={vals[f.key] ?? ""}
              onChange={(v) => setVals({ ...vals, [f.key]: v })}
            />
          ),
        )}
        {k && (
          <ActionButton
            onClick={submit}
            busy={act.busy}
            disabled={missing.length > 0}
            why={`Still needed: ${missing.join(", ")}`}
          >
            Send request
          </ActionButton>
        )}
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function RequestRow({ r, reload }: { r: Mine; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState("");
  const d = useGet<Detail>(open ? `${BASE}/requests/${r.id}` : null, [r.status]);
  const act = useAction(() => {
    setReply("");
    reload();
    d.reload();
  });
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs text-ink/60">{r.refNo}</span>
          <p className="font-medium">{r.subject}</p>
          <p className="text-xs text-ink/65">
            {r.kindLabel} · updated {when(r.updatedAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill text={r.statusText} tone={statusTone(r.status)} />
          <button
            type="button"
            className="min-h-[44px] px-2 text-sm text-navy underline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide" : "Track"}
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <Loaded q={d}>
            {(x) => (
              <>
                {x.decisionNote && (
                  <p className="text-sm">
                    <strong>Note from the office:</strong> {x.decisionNote}
                  </p>
                )}
                <ol className="space-y-1 text-sm" aria-label="Progress">
                  {x.timeline.map((t) => (
                    <li key={t.id}>
                      <span className="text-ink/60">{when(t.at)}</span> — {words(t.action)} by{" "}
                      {t.by}
                      {t.note ? `: ${t.note}` : ""}
                    </li>
                  ))}
                </ol>
                {x.moves.includes("respond") && (
                  <>
                    <TextArea label="Your reply" value={reply} onChange={setReply} rows={3} />
                    <ActionButton
                      onClick={() =>
                        void act.run(
                          `${BASE}/requests/${r.id}/respond`,
                          "POST",
                          { note: reply },
                          "Reply sent.",
                        )
                      }
                      disabled={reply.trim().length < 2}
                      why="Write your reply first."
                      busy={act.busy}
                    >
                      Send reply
                    </ActionButton>
                  </>
                )}
                {x.moves.includes("cancel") && (
                  <ActionButton
                    kind="warn"
                    onClick={() =>
                      void act.run(
                        `${BASE}/requests/${r.id}/cancel`,
                        "POST",
                        { note: "Cancelled by requester" },
                        "Request cancelled.",
                      )
                    }
                    busy={act.busy}
                  >
                    Cancel this request
                  </ActionButton>
                )}
                <Notice msg={act.msg} err={act.err} />
              </>
            )}
          </Loaded>
        </div>
      )}
    </li>
  );
}

function Events({ role }: { role: string }) {
  const q = useGet<Ev[]>(`${BASE}/career/events`);
  const act = useAction(q.reload);
  return (
    <Loaded q={q} empty={<Empty>No career events yet.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No career events yet.</Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3"
              >
                <div>
                  <p className="font-medium">{e.title}</p>
                  <p className="text-xs text-ink/65">
                    {words(e.kind)} · {e.venue} · {when(e.startsAt)} · {e.going}
                    {e.capacity ? ` of ${e.capacity}` : ""} booked
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Pill text={words(e.status)} tone={statusTone(e.status)} />
                  {e.iAmGoing ? (
                    <ActionButton
                      kind="plain"
                      onClick={() =>
                        void act.run(
                          `${BASE}/career/events/${e.id}/unrsvp`,
                          "POST",
                          {},
                          "Booking cancelled.",
                        )
                      }
                    >
                      Cancel my place
                    </ActionButton>
                  ) : (
                    <ActionButton
                      onClick={() =>
                        void act.run(
                          `${BASE}/career/events/${e.id}/rsvp`,
                          "POST",
                          {},
                          "Your place is booked.",
                        )
                      }
                      disabled={e.status !== "open" || e.full || role === ""}
                      why={e.full ? "This event is full." : "This event is not open."}
                    >
                      Book a place
                    </ActionButton>
                  )}
                </div>
              </li>
            ))}
            <Notice msg={act.msg} err={act.err} />
          </ul>
        )
      }
    </Loaded>
  );
}

const OUTCOMES = [
  { id: "employed", label: "Employed" },
  { id: "self_employed", label: "Self-employed" },
  { id: "further_study", label: "Further study" },
  { id: "seeking", label: "Looking for work" },
  { id: "other", label: "Something else" },
];
function Outcomes() {
  const q = useGet<Outcome[]>(`${BASE}/career/outcomes`);
  const [o, setO] = useState("");
  const [emp, setEmp] = useState("");
  const [job, setJob] = useState("");
  const act = useAction(() => {
    setO("");
    setEmp("");
    setJob("");
    q.reload();
  });
  const needsEmp = o === "employed" || o === "self_employed";
  return (
    <div className="space-y-3">
      <Card title="Tell us what you are doing now">
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Where are you now?"
            value={o}
            onChange={setO}
            blank="Choose…"
            options={OUTCOMES}
          />
          {needsEmp && <TextBox label="Employer or business" value={emp} onChange={setEmp} />}
          {needsEmp && <TextBox label="Job title" value={job} onChange={setJob} />}
        </div>
        <div className="mt-3">
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/career/outcomes`,
                "POST",
                { outcome: o, employer: emp, jobTitle: job },
                "Thank you. The career office will confirm it.",
              )
            }
            disabled={!o || (needsEmp && emp.trim().length < 2)}
            why="Choose where you are, and name the employer if you work."
            busy={act.busy}
          >
            Save
          </ActionButton>
        </div>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? null : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li key={r.id}>
                  {words(r.outcome)}
                  {r.employer ? ` — ${r.employer}` : ""}{" "}
                  <Pill
                    text={r.verified ? "Confirmed" : "Awaiting confirmation"}
                    tone={r.verified ? "ok" : "warn"}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export default function RequestsScreen({ role }: { role: "student" | "alumni" }) {
  const [tab, setTab] = useState("mine");
  const cat = useGet<Cat>(`${BASE}/requests/catalogue`);
  const mine = useGet<Mine[]>(`${BASE}/requests/mine`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="My requests"
        intro={
          role === "student"
            ? "Ask for an instalment plan, a document, a service or career help, and follow each request until it is done."
            : "Ask for documents, qualification verification and career help, and follow each request."
        }
      />
      <Tabs
        label="Requests"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "mine", label: "My requests" },
          { id: "new", label: "New request" },
          { id: "events", label: "Career events" },
          { id: "outcome", label: "My outcome" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "mine" && (
          <Loaded q={mine} empty={<Empty>You have not asked for anything yet.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>You have not asked for anything yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <RequestRow key={r.id} r={r} reload={mine.reload} />
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
        {tab === "new" && (
          <Loaded q={cat}>
            {(c) => (
              <NewRequest
                cat={c}
                onSent={() => {
                  mine.reload();
                  setTab("mine");
                }}
              />
            )}
          </Loaded>
        )}
        {tab === "events" && <Events role={role} />}
        {tab === "outcome" && <Outcomes />}
      </TabPanel>
    </div>
  );
}
