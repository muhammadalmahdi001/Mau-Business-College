// B2 workflow desk — "My approvals": the queue of requests this person can decide now, with the case beside it.
// Routes called: GET /workflows/instances/mine-to-act, GET /workflows/instances/my-requests (+ case routes in WorkflowCasePanel)
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Chip, FigureRow, Figure } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import WorkflowCasePanel from "./WorkflowCasePanel";
import { STATUS_TEXT, statusTone } from "./wfShared";

const BASE = "/workflows";

type Waiting = {
  id: string;
  title: string;
  startedAt: string;
  amount: string | number | null;
  currentStageOrder: number;
  dueAt: string | null;
  definition: { name: string; stages: { order: number; name: string }[] };
};
type Mine = {
  id: string;
  title: string;
  workflow: string;
  status: string;
  startedAt: string;
  amount: number | null;
};

export default function WorkflowApprovalsScreen() {
  const waiting = useGet<Waiting[]>(`${BASE}/instances/mine-to-act`);
  const mine = useGet<Mine[]>(`${BASE}/instances/my-requests`);
  const [picked, setPicked] = useState("");
  const [view, setView] = useState<"waiting" | "mine">("waiting");
  const reloadAll = () => {
    waiting.reload();
    mine.reload();
  };
  const now = Date.now();
  return (
    <div className="space-y-4">
      <PageHeader
        title="My approvals"
        intro="Requests waiting for you to decide, and the requests you started. Open one to see its evidence, history and your options."
      />
      <FigureRow>
        <Figure
          label="Waiting for you"
          value={waiting.data?.length ?? "…"}
          tone={(waiting.data?.length ?? 0) > 0 ? "warn" : "ok"}
        />
        <Figure
          label="Overdue"
          value={
            waiting.data?.filter((w) => w.dueAt && new Date(w.dueAt).getTime() < now).length ?? "…"
          }
          tone="danger"
        />
        <Figure label="Started by you" value={mine.data?.length ?? "…"} />
      </FigureRow>
      <div className="flex gap-2" role="group" aria-label="Choose a list">
        <Chip
          on={view === "waiting"}
          onClick={() => {
            setView("waiting");
            setPicked("");
          }}
        >
          Waiting for me
        </Chip>
        <Chip
          on={view === "mine"}
          onClick={() => {
            setView("mine");
            setPicked("");
          }}
        >
          My requests
        </Chip>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div>
          {view === "waiting" ? (
            <Loaded q={waiting} empty={<Empty>Nothing is waiting for you.</Empty>}>
              {(rows) =>
                rows.length === 0 ? (
                  <Empty>Nothing is waiting for you. New requests will appear here.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((r) => {
                      const stage = r.definition.stages.find(
                        (s) => s.order === r.currentStageOrder,
                      );
                      const late = !!r.dueAt && new Date(r.dueAt).getTime() < now;
                      return (
                        <li key={r.id}>
                          <button
                            type="button"
                            onClick={() => setPicked(r.id)}
                            aria-pressed={picked === r.id}
                            className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === r.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                          >
                            <span className="block font-medium">{r.title}</span>
                            <span className="block text-xs text-ink/65">
                              {r.definition.name} · {stage?.name ?? "Stage"} · started{" "}
                              {when(r.startedAt)}
                            </span>
                            {r.amount !== null && (
                              <span className="block text-xs text-ink/65">
                                KES {Number(r.amount).toLocaleString()}
                              </span>
                            )}
                            {late && <ToneBadge text="Overdue" tone="danger" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </Loaded>
          ) : (
            <Loaded q={mine} empty={<Empty>You have not started any request.</Empty>}>
              {(rows) =>
                rows.length === 0 ? (
                  <Empty>You have not started any request.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => setPicked(r.id)}
                          aria-pressed={picked === r.id}
                          className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === r.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                        >
                          <span className="block font-medium">{r.title}</span>
                          <span className="block text-xs text-ink/65">
                            {r.workflow} · {when(r.startedAt)}
                          </span>
                          <ToneBadge
                            text={STATUS_TEXT[r.status] ?? r.status}
                            tone={statusTone(r.status)}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          )}
        </div>
        <div>
          {picked ? (
            <WorkflowCasePanel key={picked} id={picked} onChanged={reloadAll} />
          ) : (
            <Hint>Choose a request on the left to open it.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}
