// B2 HRM-001/004/011/013/014 — workforce picture for HR: absence and lateness patterns, leave clashes, hiring funnel, contract horizon, appraisal spread.
// Routes called: GET /registry-b2-hr/analytics?days=
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-hr";
type A = {
  window: { from: string; to: string; days: number };
  absenceWatch: {
    userId: string;
    who: string;
    spells: number;
    days: number;
    score: number;
    band: string;
  }[];
  lateWatch: {
    userId: string;
    who: string;
    worked: number;
    late: number;
    latePct: number;
    absent: number;
  }[];
  leaveClashes: { group: string; day: string; away: number }[];
  hiring: {
    funnel: { stage: string; reached: number; passPct: number }[];
    medianDaysToHire: number;
    candidates: number;
  };
  contracts: { activeFixedTerm: number; expired: number; in30: number; in60: number; in90: number };
  ratings: { rating: string; count: number; sharePct: number }[];
};
const STAGE: Record<string, string> = {
  applied: "Applied",
  shortlisted: "Shortlisted",
  interview: "Interviewed",
  offer: "Offered",
  hired: "Hired",
};
const BAND: Record<string, string> = {
  watch: "Keep an eye on",
  talk: "Have a conversation",
  warning: "Formal review",
};

export default function HrWorkforceScreen() {
  const [days, setDays] = useState(90);
  const q = useGet<A>(`${BASE}/analytics?days=${days}`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Workforce picture"
        intro="Patterns HR should know about before they become problems. These figures are for HR only; a pattern is a reason to talk, not a finding of fault."
      />
      <label className="block text-sm font-medium">
        Look back over
        <select
          className="input mt-1 block"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[30, 90, 180, 365].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
      </label>
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure
                label="Contracts ending in 30 days"
                value={d.contracts.in30}
                tone={d.contracts.in30 ? "warn" : "ok"}
              />
              <Figure
                label="Contracts past their end date"
                value={d.contracts.expired}
                tone={d.contracts.expired ? "danger" : "ok"}
              />
              <Figure label="Typical time to hire" value={`${d.hiring.medianDaysToHire} days`} />
              <Figure label="Candidates on record" value={d.hiring.candidates} />
            </FigureRow>
            {d.contracts.expired > 0 && (
              <Banner tone="danger" title="Some contracts have run past their end date">
                Renew or end them on the contracts desk so the record is correct.
              </Banner>
            )}
            <Card title="Sickness absence to look at">
              {d.absenceWatch.length === 0 ? (
                <Empty>Nobody is above the watch level.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.absenceWatch.map((a) => (
                    <li key={a.userId} className="flex flex-wrap justify-between gap-2">
                      <span>{a.who}</span>
                      <span>
                        {a.spells} spells, {a.days} days · score {a.score}{" "}
                        <ToneBadge
                          text={BAND[a.band] ?? a.band}
                          tone={a.band === "warning" ? "danger" : "warn"}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink/70">
                The score is the number of separate absences, squared, times the total days. Many
                short absences score higher than one long one.
              </p>
            </Card>
            <Card title="Frequently late">
              {d.lateWatch.length === 0 ? (
                <Empty>No one was late on one day in five or more.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.lateWatch.map((l) => (
                    <li key={l.userId} className="flex justify-between">
                      <span>{l.who}</span>
                      <span>
                        late {l.late} of {l.worked} days ({l.latePct}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Days when too many in a department are on leave">
              {d.leaveClashes.length === 0 ? (
                <Banner tone="ok" title="No clashes in the next two months" />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.leaveClashes.map((c) => (
                    <li key={`${c.group}-${c.day}`}>
                      {c.day}: {c.away} away in {c.group}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Hiring funnel">
              <ul className="space-y-2 text-sm">
                {d.hiring.funnel.map((f) => (
                  <li key={f.stage}>
                    <span>
                      {STAGE[f.stage] ?? f.stage}: <b>{f.reached}</b> ({f.passPct}%)
                    </span>
                    <Meter value={f.passPct} label={STAGE[f.stage] ?? f.stage} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Appraisal ratings">
              {d.ratings.length === 0 ? (
                <Empty>No appraisals have been finalised yet.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.ratings.map((r) => (
                    <li key={r.rating} className="flex justify-between">
                      <span>{r.rating}</span>
                      <span>
                        {r.count} ({r.sharePct}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Loaded>
    </div>
  );
}
