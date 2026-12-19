// B2 workflow desk — overdue approvals, due-soon list, escalations and the deadline sweep.
// Routes called: GET /workflows/overdue, POST /workflows/overdue/sweep, GET /workflows/overdue/sweeps, GET /workflows/escalations
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { roleName } from "./wfShared";

const BASE = "/workflows";

type Item = {
  instanceId: string;
  title: string;
  workflow: string;
  stageName: string;
  approverRole: string;
  startedByName: string;
  dueAt: string | null;
  dueText: string;
  hoursOverdue: number;
  escalationLevel: number;
};
type Overdue = { overdue: Item[]; dueSoon: Item[]; onTrack: number };
type Sweep = {
  id: string;
  ranAt: string;
  checked: number;
  overdueMarked: number;
  escalated: number;
  manual: boolean;
};
type Esc = {
  id: string;
  instanceId: string;
  title: string;
  status: string;
  startedByName: string;
  stageOrder: number;
  level: number;
  fromRole: string | null;
  toRole: string;
  reason: string;
  notified: number;
  at: string;
};

export default function WorkflowOverdueScreen() {
  const list = useGet<Overdue>(`${BASE}/overdue`);
  const sweeps = useGet<Sweep[]>(`${BASE}/overdue/sweeps`);
  const esc = useGet<Esc[]>(`${BASE}/escalations`);
  const act = useAction(() => {
    list.reload();
    sweeps.reload();
    esc.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Overdue approvals"
        intro="Requests that have waited past their stage deadline, requests due soon, and what has been escalated. The sweep also runs on its own once a day when the scheduler is switched on."
        actions={
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/overdue/sweep`,
                "POST",
                undefined,
                "Sweep finished. Approvers have been alerted and escalations recorded.",
              )
            }
          >
            {act.busy ? "Running…" : "Run the deadline sweep now"}
          </button>
        }
      />
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={list}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure
                label="Overdue"
                value={d.overdue.length}
                tone={d.overdue.length ? "danger" : "ok"}
              />
              <Figure
                label="Due in 24 hours"
                value={d.dueSoon.length}
                tone={d.dueSoon.length ? "warn" : "ok"}
              />
              <Figure label="On track" value={d.onTrack} tone="ok" />
            </FigureRow>
            <Group title="Overdue" rows={d.overdue} tone="danger" none="Nothing is overdue." />
            <Group
              title="Due within 24 hours"
              rows={d.dueSoon}
              tone="warn"
              none="Nothing is due in the next 24 hours."
            />
          </div>
        )}
      </Loaded>
      <Card title="Escalations">
        <Loaded q={esc} empty={<Empty>No escalations yet.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No escalations yet.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {rows.map((e) => (
                  <li key={e.id} className="py-2">
                    <p>
                      <strong>{e.title}</strong> — level {e.level}, from {roleName(e.fromRole)} to{" "}
                      {roleName(e.toRole)}
                    </p>
                    <p className="text-xs text-ink/65">
                      {e.reason} · {e.notified} people told · {when(e.at)} · request is now{" "}
                      {e.status.replace(/_/g, " ")}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
      <Card title="Sweep history">
        <Loaded q={sweeps} empty={<Empty>The sweep has not run yet.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>The sweep has not run yet.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {rows.map((s) => (
                  <li key={s.id} className="py-2">
                    {when(s.ranAt)} · {s.manual ? "run by an administrator" : "scheduled"} · checked{" "}
                    {s.checked}, newly overdue {s.overdueMarked}, escalated {s.escalated}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

function Group({
  title,
  rows,
  tone,
  none,
}: {
  title: string;
  rows: Item[];
  tone: "danger" | "warn";
  none: string;
}) {
  if (rows.length === 0)
    return (
      <Banner tone="ok" title={title}>
        {none}
      </Banner>
    );
  return (
    <Card title={`${title} (${rows.length})`} tone={tone}>
      <ul className="divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.instanceId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <strong>{r.title}</strong>
              <span className="block text-xs text-ink/65">
                {r.workflow} · waiting at “{r.stageName}” for {roleName(r.approverRole)} · started
                by {r.startedByName}
              </span>
            </span>
            <span className="flex items-center gap-2">
              {r.escalationLevel > 0 && (
                <ToneBadge text={`Escalated ×${r.escalationLevel}`} tone="warn" />
              )}
              <ToneBadge text={r.dueText} tone={tone} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
