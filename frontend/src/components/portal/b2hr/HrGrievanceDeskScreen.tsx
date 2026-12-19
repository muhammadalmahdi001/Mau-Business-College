// B2 HRM-027 (HR desk) — confidential grievance handling: assign an independent investigator, record steps and outcome.
// Routes called: GET /registry-b2-hr/grievances, GET /grievances/:id, POST /grievances/:id/{assign,move,notes}
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Check, Field } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type Row = {
  id: string;
  caseNumber: string;
  category: string;
  summary: string;
  status: string;
  raisedBy: string;
  against: string;
  assignedTo: string;
  createdAt: string;
  sla: { late: boolean; days: number };
};
type Detail = {
  id: string;
  caseNumber: string;
  category: string;
  summary: string;
  detail: string;
  status: string;
  outcome: string | null;
  raisedBy: string;
  against: string;
  assignedTo: string;
  events: {
    id: string;
    action: string;
    note: string | null;
    by: string;
    at: string;
    visibleToRaiser: boolean;
  }[];
};
const TABS = [
  { id: "", label: "Open" },
  { id: "resolved", label: "Resolved" },
  { id: "withdrawn", label: "Withdrawn" },
];

export default function HrGrievanceDeskScreen() {
  const [tab, setTab] = useState("");
  const [picked, setPicked] = useState("");
  const q = useGet<Row[]>(`${BASE}/grievances${tab ? `?status=${tab}` : ""}`, [tab]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Grievance desk"
        intro="You will not see a grievance you raised or one raised against you. The investigator cannot be a party to the case."
      />
      <Tabs
        tabs={TABS}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPicked("");
        }}
        label="Grievances"
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Loaded q={q} empty={<Empty>No grievances here.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No grievances here.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      aria-pressed={picked === g.id}
                      onClick={() => setPicked(g.id)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === g.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">
                        {g.caseNumber} · {g.summary}
                      </span>
                      <span className="block text-xs text-ink/65">
                        {g.category} · open {g.sla.days} days
                        {g.assignedTo ? ` · ${g.assignedTo}` : " · unassigned"}
                      </span>
                      <ToneBadge
                        text={g.sla.late ? "Late" : g.status}
                        tone={g.sla.late ? "danger" : tone(g.status)}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div>
          {picked ? (
            <Case key={picked} id={picked} onDone={q.reload} />
          ) : (
            <Hint>Choose a case.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}

function Case({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useGet<Detail>(`${BASE}/grievances/${id}`, [id]);
  const [who, setWho] = useState<Person | null>(null);
  const [note, setNote] = useState("");
  const [visible, setVisible] = useState(false);
  const act = useAction(() => {
    setNote("");
    q.reload();
    onDone();
  });
  return (
    <Loaded q={q}>
      {(g) => (
        <div className="space-y-3">
          <h2 className="font-display text-lg">
            {g.caseNumber} · {g.summary}
          </h2>
          <p className="text-sm text-ink/70">
            {g.category} · raised by {g.raisedBy}
            {g.against ? ` · concerning ${g.against}` : ""} ·{" "}
            {g.assignedTo ? `investigator ${g.assignedTo}` : "no investigator yet"}
          </p>
          <Card title="What was reported">
            <p className="whitespace-pre-wrap text-sm">{g.detail}</p>
          </Card>
          {g.outcome && (
            <Banner tone="ok" title="Outcome">
              {g.outcome}
            </Banner>
          )}
          {!["resolved", "withdrawn"].includes(g.status) && (
            <Card title="Handle this case">
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">
                    Assign an investigator{g.assignedTo ? ` (now ${g.assignedTo})` : ""}:{" "}
                    {who?.name ?? "not chosen"}
                  </p>
                  <StaffPicker label="Find a person" base={BASE} onPick={setWho} />
                  <button
                    type="button"
                    disabled={act.busy || !who}
                    className="mt-2 min-h-[44px] border border-navy px-3 text-navy disabled:opacity-50"
                    onClick={() =>
                      void act.run(
                        `${BASE}/grievances/${id}/assign`,
                        "POST",
                        { assigneeId: who!.id },
                        "Investigator assigned.",
                      )
                    }
                  >
                    Assign
                  </button>
                </div>
                <Field
                  label="Note, outcome or reason for escalating"
                  value={note}
                  onChange={setNote}
                  area
                  rows={3}
                  max={3000}
                />
                <Check
                  label="Let the person who raised it see this step"
                  checked={visible}
                  onChange={setVisible}
                />
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={act.busy || note.trim().length < 3}
                    className="min-h-[44px] border border-navy px-3 text-navy disabled:opacity-50"
                    onClick={() =>
                      void act.run(
                        `${BASE}/grievances/${id}/notes`,
                        "POST",
                        { note, visibleToRaiser: visible },
                        "Note added.",
                      )
                    }
                  >
                    Add as a note
                  </button>
                  <button
                    type="button"
                    disabled={act.busy || note.trim().length < 10}
                    className="min-h-[44px] bg-navy px-3 text-white disabled:opacity-50"
                    onClick={() =>
                      void act.run(
                        `${BASE}/grievances/${id}/move`,
                        "POST",
                        { to: "resolved", note, visibleToRaiser: true },
                        "Resolved and the person told.",
                      )
                    }
                  >
                    Resolve with this outcome
                  </button>
                  {g.status === "investigating" && (
                    <button
                      type="button"
                      disabled={act.busy || note.trim().length < 10}
                      className="min-h-[44px] border border-gold px-3 disabled:opacity-50"
                      onClick={() =>
                        void act.run(
                          `${BASE}/grievances/${id}/move`,
                          "POST",
                          { to: "escalated", note, visibleToRaiser: visible },
                          "Escalated.",
                        )
                      }
                    >
                      Escalate
                    </button>
                  )}
                </div>
                <Notice msg={act.msg} err={act.err} />
              </div>
            </Card>
          )}
          <Card title="Case history">
            <ul className="divide-y divide-line text-sm">
              {g.events.map((e) => (
                <li key={e.id} className="py-2">
                  <p>
                    <strong>{e.action}</strong> · {e.by} · {when(e.at)}
                    {!e.visibleToRaiser && (
                      <span className="text-xs text-ink/55">
                        {" "}
                        (hidden from the person who raised it)
                      </span>
                    )}
                  </p>
                  {e.note && <p className="text-ink/75">{e.note}</p>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
