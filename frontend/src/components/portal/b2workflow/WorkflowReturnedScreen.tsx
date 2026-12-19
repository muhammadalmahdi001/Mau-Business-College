// B2 workflow desk — requests sent back to you: read the reason, fix, resubmit.
// Routes called: GET /workflows/instances/returned-to-me (+ case/resubmit routes in WorkflowCasePanel)
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import WorkflowCasePanel from "./WorkflowCasePanel";

const BASE = "/workflows";
type Row = {
  id: string;
  title: string;
  workflow: string;
  amount: number | null;
  returnedAtStage: string;
  returnedBy: string;
  reason: string;
  returnedAt: string | null;
  resubmitCount: number;
};

export default function WorkflowReturnedScreen() {
  const q = useGet<Row[]>(`${BASE}/instances/returned-to-me`);
  const [picked, setPicked] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Sent back to me"
        intro="An approver sent these requests back. Read their reason, add what was missing, and resubmit."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Loaded q={q} empty={<Empty>Nothing has been sent back to you.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nothing has been sent back to you.</Empty>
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
                        {r.workflow} · sent back at “{r.returnedAtStage}” by {r.returnedBy} ·{" "}
                        {when(r.returnedAt)}
                      </span>
                      {r.reason && (
                        <span className="mt-1 block text-xs italic text-ink/80">“{r.reason}”</span>
                      )}
                      {r.resubmitCount > 0 && (
                        <ToneBadge text={`Resubmitted ${r.resubmitCount}×`} tone="warn" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div>
          {picked ? (
            <WorkflowCasePanel key={picked} id={picked} onChanged={q.reload} />
          ) : (
            <Hint>Choose a request to fix and resubmit.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}
