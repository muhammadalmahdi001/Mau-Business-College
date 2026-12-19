// B2 workflow desk — administrator case finder: search every request, open its full case (integrity, cancel, reverse).
// Routes called: GET /workflows/instances/search (+ case routes in WorkflowCasePanel)
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Chip, SearchBox } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge, useDebounced } from "../ui57";
import WorkflowCasePanel from "./WorkflowCasePanel";
import { STATUS_TEXT, statusTone } from "./wfShared";

const BASE = "/workflows";
type Row = {
  id: string;
  title: string;
  workflow: string;
  status: string;
  startedByName: string;
  startedAt: string;
};

const FILTERS: { id: string; label: string }[] = [
  { id: "", label: "All" },
  { id: "in_progress", label: "Waiting" },
  { id: "returned", label: "Sent back" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "cancelled", label: "Cancelled" },
  { id: "reversed", label: "Reversed" },
];

export default function WorkflowCaseScreen() {
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const typed = useDebounced(text, 350);
  const list = useGet<Row[]>(
    `${BASE}/instances/search?status=${encodeURIComponent(status)}&q=${encodeURIComponent(typed)}`,
  );
  const [picked, setPicked] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Request cases"
        intro="Find any workflow request, check that its history has not been tampered with, and cancel or reverse it when an administrator must."
      />
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox label="Search by title" value={text} onChange={setText} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <Chip key={f.id || "all"} on={status === f.id} onClick={() => setStatus(f.id)}>
              {f.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Loaded q={list} empty={<Empty>No requests match.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No requests match.</Empty>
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
                        {r.workflow} · {r.startedByName} · {when(r.startedAt)}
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
        <div>
          {picked ? (
            <WorkflowCasePanel key={picked} id={picked} onChanged={list.reload} />
          ) : (
            <Hint>Choose a request to open its case.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}
