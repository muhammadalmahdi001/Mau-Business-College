// B2 HRM-027 (staff self-service) — raise a confidential grievance and follow its progress.
// Routes called: GET /registry-b2-hr/grievances/mine, POST /registry-b2-hr/grievances, POST /registry-b2-hr/grievances/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type G = {
  id: string;
  caseNumber: string;
  category: string;
  summary: string;
  status: string;
  outcome: string | null;
  createdAt: string;
  events: { id: string; action: string; note: string | null; at: string }[];
};
const CATS = [
  { id: "workload", label: "Workload" },
  { id: "conduct", label: "Conduct of a colleague or manager" },
  { id: "pay", label: "Pay or benefits" },
  { id: "safety", label: "Health and safety" },
  { id: "discrimination", label: "Discrimination or harassment" },
  { id: "other", label: "Something else" },
];

export default function StaffGrievanceScreen() {
  const q = useGet<G[]>(`${BASE}/grievances/mine`);
  const [category, setCategory] = useState("");
  const [summary, setSummary] = useState("");
  const [detail, setDetail] = useState("");
  const [against, setAgainst] = useState<Person | null>(null);
  const act = useAction(() => {
    setSummary("");
    setDetail("");
    setAgainst(null);
    setCategory("");
    q.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Raise a grievance"
        intro="Tell HR about a problem at work. Only HR and the investigator handling your case can read it."
      />
      <Banner title="Confidential">
        Your grievance is not visible to your line manager or to the person it concerns. Nobody who
        is named in it can investigate it.
      </Banner>
      <Card title="New grievance">
        <div className="space-y-2">
          <label className="block text-sm font-medium">
            What is it about?
            <select
              className="input mt-1 block"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Choose one</option>
              {CATS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Field label="Short summary" value={summary} onChange={setSummary} max={160} />
          <Field
            label="What happened?"
            value={detail}
            onChange={setDetail}
            area
            rows={5}
            max={4000}
            hint="Dates, places and who was involved help the investigator."
          />
          <div>
            <p className="text-sm font-medium">Is it about a particular person? (optional)</p>
            {against ? (
              <p className="text-sm">
                {against.name}{" "}
                <button type="button" className="underline" onClick={() => setAgainst(null)}>
                  Remove
                </button>
              </p>
            ) : (
              <StaffPicker label="Find the person" base={BASE} onPick={setAgainst} />
            )}
          </div>
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/grievances`,
                "POST",
                { category, summary, detail, againstUserId: against?.id ?? null },
                "Your grievance was received. HR will assign an investigator.",
              )
            }
          >
            Send to HR
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={q} empty={<Empty>You have not raised any grievances.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>You have not raised any grievances.</Empty>
          ) : (
            <div className="space-y-3">
              {rows.map((g) => (
                <Card
                  key={g.id}
                  title={`${g.caseNumber} · ${g.summary}`}
                  action={<ToneBadge text={g.status} tone={tone(g.status)} />}
                >
                  <p className="text-xs text-ink/65">Raised {when(g.createdAt)}</p>
                  {g.outcome && (
                    <p className="mt-1 text-sm">
                      <strong>Outcome:</strong> {g.outcome}
                    </p>
                  )}
                  <ul className="mt-2 text-xs text-ink/70">
                    {g.events.map((e) => (
                      <li key={e.id}>
                        {when(e.at)} · {e.action}
                        {e.note ? `: ${e.note}` : ""}
                      </li>
                    ))}
                  </ul>
                  {!["resolved", "withdrawn"].includes(g.status) && (
                    <div className="mt-2">
                      <TwoStep
                        label="Withdraw this grievance"
                        sure="Yes, withdraw"
                        danger
                        onYes={() =>
                          void act.run(
                            `${BASE}/grievances/${g.id}/withdraw`,
                            "POST",
                            undefined,
                            "Withdrawn.",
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
