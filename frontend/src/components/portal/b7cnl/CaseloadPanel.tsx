// Routes called: GET /registry-b7-cnl/caseload, /caseload/unassigned; POST /registry-b7-cnl/caseload/cases/:id/claim
import { Loaded, useGet, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-cnl";
type Load = {
  counsellorId: string;
  name: string;
  mine: boolean;
  openCases: number;
  activePlans: number;
  plansDue: number;
  flag: string;
};
type Board = {
  summary: {
    open: number;
    unassigned: number;
    aged: number;
    waitingFirstContact: number;
    lateFirstContact: number;
    medianDaysToFirstContact: number | null;
    firstContactDays: number;
  };
  suggestedNext: string | null;
  counsellors: Load[];
  ageing: { band: string; count: number }[];
};
type Waiting = { items: { id: string; student: string; waitingSince: string; band: string }[] };
const BAND = { new: "Under 3 days", waiting: "3 to 14 days", aged: "Over 14 days" } as Record<
  string,
  string
>;

export default function CaseloadPanel() {
  const q = useGet<Board>(`${BASE}/caseload`);
  const w = useGet<Waiting>(`${BASE}/caseload/unassigned`);
  const act = useDo(() => {
    q.reload();
    w.reload();
  });
  return (
    <div className="space-y-4">
      {act.view}
      <Loaded q={q}>
        {(d) => (
          <>
            <FigureRow>
              <Figure label="Open cases" value={d.summary.open} />
              <Figure
                label="Not yet taken"
                value={d.summary.unassigned}
                tone={d.summary.unassigned ? "warn" : undefined}
              />
              <Figure
                label={`No contact after ${d.summary.firstContactDays} days`}
                value={d.summary.lateFirstContact}
                tone={d.summary.lateFirstContact ? "danger" : undefined}
              />
              <Figure
                label="Median days to first contact"
                value={d.summary.medianDaysToFirstContact ?? 0}
              />
            </FigureRow>
            <Card title="Who is carrying what">
              {d.suggestedNext && (
                <p className="mb-2 text-sm">
                  Next new case should go to {d.suggestedNext}, who has the lightest load.
                </p>
              )}
              {d.counsellors.length === 0 && <Empty>No counsellors found.</Empty>}
              <ul className="space-y-1 text-sm">
                {d.counsellors.map((c) => (
                  <li key={c.counsellorId} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {c.name}
                      {c.mine ? " (you)" : ""}
                    </span>
                    <span>
                      {c.openCases} open, {c.activePlans} plans, {c.plansDue} reviews due{" "}
                      {c.flag === "heavy"
                        ? "· heavy load"
                        : c.flag === "light"
                          ? "· room for more"
                          : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="How long open cases have waited">
              <ul className="text-sm">
                {d.ageing.map((a) => (
                  <li key={a.band}>
                    {BAND[a.band] ?? a.band}: {a.count}
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </Loaded>
      <Loaded q={w}>
        {(x) => (
          <Card title="Cases nobody has taken">
            {x.items.length === 0 && <Empty>Every open case has a counsellor.</Empty>}
            {x.items.map((i) => (
              <Item
                key={i.id}
                title={i.student}
                sub={`Waiting since ${day(i.waitingSince)}`}
                badges={
                  <Status
                    s={i.band === "aged" ? "overdue" : i.band === "waiting" ? "waiting" : "new"}
                    text={BAND[i.band]}
                  />
                }
                actions={
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/caseload/cases/${i.id}/claim`,
                        "POST",
                        {},
                        "You have taken this case.",
                      )
                    }
                  >
                    Take this case
                  </ActionButton>
                }
              />
            ))}
          </Card>
        )}
      </Loaded>
    </div>
  );
}
