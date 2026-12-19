// B2 ADS-006/009/010, APP-006/008 — admissions desk overview: funnel, offers, seat use, appeals, longest waits.
// Routes called: GET /registry-b2-applicant/overview
import { Loaded, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Ov = {
  total: number;
  funnel: { stage: string; count: number; sharePct: number }[];
  offers: {
    issued: number;
    accepted: number;
    declined: number;
    expired: number;
    withdrawn: number;
    pending: number;
    acceptancePct: number;
    medianDaysToRespond: number;
  };
  capacity: {
    programme: string;
    intakeKey: string;
    capacity: number;
    committed: number;
    free: number;
    usedPct: number;
    band: string;
  }[];
  appeals: {
    filed: number;
    open: number;
    decided: number;
    upheldPct: number;
    medianDaysToDecide: number;
  };
  waiting: { id: string; name: string; ref: string; status: string; days: number }[];
};
const STAGE: Record<string, string> = {
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  WAITLISTED: "Waiting list",
  ADMITTED: "Admitted",
  REGISTERED: "Registered",
  REJECTED: "Not admitted",
};
const BAND: Record<string, { text: string; tone: "ok" | "warn" | "danger" }> = {
  open: { text: "Seats available", tone: "ok" },
  nearly_full: { text: "Nearly full", tone: "warn" },
  full: { text: "Full", tone: "warn" },
  over: { text: "Over capacity", tone: "danger" },
};

export default function AdmissionsOverviewScreen() {
  const q = useGet<Ov>(`${BASE}/overview`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Admissions overview"
        intro="Where applications stand, how offers are being answered, how full each intake is, and who has been waiting longest for a decision."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Applications" value={d.total} />
              <Figure
                label="Offers out"
                value={d.offers.pending}
                hint={`${d.offers.issued} issued in all`}
              />
              <Figure
                label="Offers accepted"
                value={`${d.offers.acceptancePct}%`}
                hint={`of those answered; typical reply ${d.offers.medianDaysToRespond} days`}
                tone={d.offers.acceptancePct < 50 ? "warn" : "ok"}
              />
              <Figure
                label="Appeals open"
                value={d.appeals.open}
                tone={d.appeals.open ? "warn" : "ok"}
              />
            </FigureRow>
            <Card title="Application stages">
              <ul className="space-y-2 text-sm">
                {d.funnel.map((f) => (
                  <li key={f.stage}>
                    <span>
                      {STAGE[f.stage] ?? f.stage}: <b>{f.count}</b> ({f.sharePct}%)
                    </span>
                    <Meter value={f.sharePct} label={STAGE[f.stage] ?? f.stage} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Seats by intake">
              {d.capacity.length === 0 ? (
                <Empty>No intake capacities have been set yet.</Empty>
              ) : (
                <ul className="space-y-2 text-sm">
                  {d.capacity.map((c) => (
                    <li key={`${c.programme}-${c.intakeKey}`}>
                      <p>
                        {c.programme} · {c.intakeKey}: {c.committed} of {c.capacity} seats committed{" "}
                        <ToneBadge
                          text={BAND[c.band]?.text ?? c.band}
                          tone={BAND[c.band]?.tone ?? "ok"}
                        />
                      </p>
                      <Meter
                        value={Math.min(100, c.usedPct)}
                        label={`${c.programme} ${c.intakeKey} seats`}
                        tone={c.band === "over" ? "danger" : c.band === "open" ? "ok" : "warn"}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Appeals">
              <p className="text-sm">
                {d.appeals.filed} filed · {d.appeals.decided} decided · {d.appeals.upheldPct}%
                upheld · typical decision in {d.appeals.medianDaysToDecide} days.
              </p>
            </Card>
            <Card title="Waiting longest for a decision">
              {d.waiting.length === 0 ? (
                <Banner tone="ok" title="Nobody has waited more than a week" />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.waiting.map((w) => (
                    <li key={w.id} className="flex justify-between">
                      <span>
                        {w.name || w.id} <span className="text-xs text-ink/60">{w.ref}</span>
                      </span>
                      <span>
                        {w.days} days · {STAGE[w.status] ?? w.status}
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
