// Routes called: GET /registry-b7-tvc/assessor-watch; POST /registry-b7-tvc/assessor-watch/remind
import { Loaded, useGet, day } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-tvc";
type Row = {
  id: string;
  assessor: string;
  bodyCode: string;
  licenceNo: string;
  expiresAt: string;
  daysLeft: number;
  state: string;
  exposedSessions: number;
  nextThirtyDays: number;
  overCap: boolean;
};
type Watch = {
  canNotify: boolean;
  warnDays: number;
  cap: number;
  summary: {
    lapsed: number;
    expiring: number;
    suspended: number;
    exposed: number;
    overCap: number;
  };
  items: Row[];
  all: number;
};
const TEXT: Record<string, string> = {
  lapsed: "Lapsed",
  expiring: "Expiring",
  suspended: "Suspended",
  valid: "In date",
};

export default function AssessorWatchPanel() {
  const q = useGet<Watch>(`${BASE}/assessor-watch`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure
              label="Lapsed"
              value={d.summary.lapsed}
              tone={d.summary.lapsed ? "danger" : undefined}
            />
            <Figure
              label={`Ending in ${d.warnDays} days`}
              value={d.summary.expiring}
              tone={d.summary.expiring ? "warn" : undefined}
            />
            <Figure
              label="Sessions after a licence ends"
              value={d.summary.exposed}
              tone={d.summary.exposed ? "danger" : undefined}
            />
            <Figure
              label={`Over ${d.cap} sessions in 30 days`}
              value={d.summary.overCap}
              tone={d.summary.overCap ? "warn" : undefined}
            />
          </FigureRow>
          {d.canNotify && (
            <ActionButton
              busy={act.busy}
              disabled={d.summary.lapsed + d.summary.expiring === 0}
              why="No licence is lapsed or ending soon."
              onClick={() =>
                void act.run(
                  `${BASE}/assessor-watch/remind`,
                  "POST",
                  {},
                  "Assessors have been reminded.",
                )
              }
            >
              Remind assessors
            </ActionButton>
          )}
          {d.items.length === 0 && (
            <Empty>All {d.all} assessor licences are in date with no sessions at risk.</Empty>
          )}
          {d.items.map((i) => (
            <Item
              key={i.id}
              title={i.assessor}
              sub={`${i.bodyCode} licence ${i.licenceNo}, ends ${day(i.expiresAt)}`}
              badges={
                <Status
                  s={i.state === "valid" ? "done" : i.state === "expiring" ? "waiting" : "overdue"}
                  text={TEXT[i.state]}
                />
              }
            >
              <p className="text-sm">
                {i.exposedSessions > 0
                  ? `${i.exposedSessions} planned session(s) fall after the licence ends or while it is not active. `
                  : ""}
                {i.nextThirtyDays} session(s) planned in the next 30 days
                {i.overCap ? ", more than one person should carry" : ""}.
              </p>
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
