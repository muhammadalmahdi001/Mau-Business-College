// B2 ADS-019 — review admission appeals: take it up, record reasons, uphold, dismiss or refer.
// Routes called: GET /registry-b2-applicant/appeals, GET /registry-b2-applicant/appeals/:id, POST /registry-b2-applicant/appeals/:id/move
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Row = {
  id: string;
  refNumber: string;
  applicant: string;
  status: string;
  decisionStatus: string;
  createdAt: string;
  reviewer: string | null;
};
type Detail = {
  id: string;
  status: string;
  grounds: string;
  decisionStatus: string;
  decisionNote: string | null;
  outcomeNote: string | null;
  refNumber: string;
  applicant: string;
  programme: string;
  originalDecisionBy: string;
  reviewer: string | null;
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
};
const TABS = [
  { id: "", label: "Needs action" },
  { id: "upheld", label: "Upheld" },
  { id: "dismissed", label: "Dismissed" },
  { id: "withdrawn", label: "Withdrawn" },
];
const WORDS: Record<string, string> = {
  filed: "New",
  in_review: "In review",
  referred: "Referred",
  upheld: "Upheld",
  dismissed: "Dismissed",
  withdrawn: "Withdrawn",
};

export default function AdmissionsAppealsScreen() {
  const [tab, setTab] = useState("");
  const q = useGet<Row[]>(`${BASE}/appeals${tab ? `?status=${tab}` : ""}`, [tab]);
  const [picked, setPicked] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Admission appeals"
        intro="The person who made the original decision cannot review the appeal. An upheld appeal sends the application back for a fresh review."
      />
      <Tabs
        tabs={TABS}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPicked("");
        }}
        label="Appeal status"
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Loaded q={q} empty={<Empty>No appeals here.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No appeals here.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-pressed={picked === r.id}
                      onClick={() => setPicked(r.id)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === r.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">{r.applicant}</span>
                      <span className="block text-xs text-ink/65">
                        {r.refNumber} · against a {r.decisionStatus.toLowerCase()} decision ·{" "}
                        {when(r.createdAt)}
                      </span>
                      <ToneBadge
                        text={WORDS[r.status] ?? r.status}
                        tone={r.status === "filed" ? "warn" : "neutral"}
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
            <Review key={picked} id={picked} onDone={q.reload} />
          ) : (
            <Hint>Choose an appeal to read it.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}

function Review({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useGet<Detail>(`${BASE}/appeals/${id}`, [id]);
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    q.reload();
    onDone();
  });
  const move = (to: string, ok: string) =>
    void act.run(`${BASE}/appeals/${id}/move`, "POST", { to, note }, ok);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <h2 className="font-display text-lg">
            {d.applicant} · {d.refNumber}
          </h2>
          <p className="text-sm text-ink/70">
            {d.programme} · original decision by {d.originalDecisionBy}
            {d.reviewer ? ` · reviewer ${d.reviewer}` : ""}
          </p>
          {d.decisionNote && <Banner title="Original decision note">{d.decisionNote}</Banner>}
          <Card title="Applicant's grounds">
            <p className="whitespace-pre-wrap text-sm">{d.grounds}</p>
          </Card>
          {d.outcomeNote && (
            <Banner tone="ok" title="Outcome recorded">
              {d.outcomeNote}
            </Banner>
          )}
          {["filed", "in_review", "referred"].includes(d.status) && (
            <Card title="Your action">
              <div className="space-y-2">
                <Field
                  label="Reasons (required to uphold, dismiss or refer; the applicant will see them)"
                  value={note}
                  onChange={setNote}
                  area
                  rows={3}
                  max={2000}
                />
                <div className="flex flex-wrap items-center gap-4">
                  {d.status === "filed" && (
                    <button
                      type="button"
                      disabled={act.busy}
                      className="min-h-[44px] bg-navy px-4 text-white"
                      onClick={() => move("in_review", "You have taken this appeal up.")}
                    >
                      Take it up for review
                    </button>
                  )}
                  {d.status !== "filed" && (
                    <>
                      <TwoStep
                        label="Uphold the appeal"
                        sure="Yes, uphold"
                        disabled={act.busy || note.trim().length < 10}
                        onYes={() =>
                          move("upheld", "Appeal upheld. The application is back under review.")
                        }
                      />
                      <TwoStep
                        label="Dismiss the appeal"
                        sure="Yes, dismiss"
                        danger
                        disabled={act.busy || note.trim().length < 10}
                        onYes={() => move("dismissed", "Appeal dismissed and the applicant told.")}
                      />
                      {d.status === "in_review" && (
                        <TwoStep
                          label="Refer to the Principal"
                          sure="Yes, refer"
                          disabled={act.busy || note.trim().length < 10}
                          onYes={() => move("referred", "Referred.")}
                        />
                      )}
                    </>
                  )}
                </div>
                <Notice msg={act.msg} err={act.err} />
              </div>
            </Card>
          )}
          <Card title="History">
            <ul className="divide-y divide-line text-sm">
              {d.events.map((e) => (
                <li key={e.id} className="py-2">
                  <p>
                    <strong>{WORDS[e.action] ?? e.action}</strong> · {e.by} · {when(e.at)}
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
