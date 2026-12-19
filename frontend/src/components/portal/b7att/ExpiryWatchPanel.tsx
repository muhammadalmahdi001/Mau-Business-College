// Routes called: GET /registry-b7-att/expiry-watch; POST /registry-b7-att/expiry-watch/notify
import { Loaded, useGet, day } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-att";
type Finding = { kind: string; on: string; days: number; state: string };
type Row = {
  employerId: string;
  employer: string;
  severity: number;
  findings: Finding[];
  capacity: { active: number; max: number; free: number; state: string };
  coversPlacements: boolean;
};
type Watch = {
  canNotify: boolean;
  warnDays: number;
  summary: { expired: number; soon: number; verified: number };
  items: Row[];
};

export default function ExpiryWatchPanel() {
  const q = useGet<Watch>(`${BASE}/expiry-watch`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure
              label="Already expired"
              value={d.summary.expired}
              tone={d.summary.expired ? "danger" : undefined}
            />
            <Figure
              label={`Expiring in ${d.warnDays} days`}
              value={d.summary.soon}
              tone={d.summary.soon ? "warn" : undefined}
            />
            <Figure label="Verified employers" value={d.summary.verified} />
          </FigureRow>
          {d.canNotify && (
            <ActionButton
              busy={act.busy}
              disabled={d.items.length === 0}
              why="Every verified employer is in date, so there is nothing to send."
              onClick={() =>
                void act.run(
                  `${BASE}/expiry-watch/notify`,
                  "POST",
                  {},
                  "Attachment officers have been sent the list.",
                )
              }
            >
              Send the list to attachment officers
            </ActionButton>
          )}
          {d.items.length === 0 && (
            <Empty>
              No verified employer has a check running out in the next {d.warnDays} days.
            </Empty>
          )}
          {d.items.map((i) => (
            <Item
              key={i.employerId}
              title={i.employer}
              sub={`${i.capacity.active} of ${i.capacity.max} places in use`}
              badges={
                <Status
                  s={i.severity === 2 ? "overdue" : "waiting"}
                  text={i.severity === 2 ? "Expired" : "Expiring"}
                />
              }
            >
              <ul className="list-disc pl-5 text-sm">
                {i.findings.map((f) => (
                  <li key={f.kind}>
                    {f.kind === "insurance" ? "Insurance" : "Verification"}{" "}
                    {f.state === "expired"
                      ? `ended ${day(f.on)}`
                      : `ends ${day(f.on)} (${f.days} days)`}
                  </li>
                ))}
              </ul>
              {!i.coversPlacements && (
                <Banner tone="warn" title="Ends before a placement does">
                  A learner is still placed here after this date. Renew first or move the placement.
                </Banner>
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
