// B3 HRM-025 — HR reviews record-correction requests and applies or rejects them.
// Routes called: GET /registry-b3-hr/corrections/queue; POST /corrections/:id/decide
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, tone } from "../b3shared";

const BASE = "/registry-b3-hr";
type Item = {
  id: string;
  person: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  evidenceNote: string;
  evidenceUrl: string | null;
  status: string;
  decidedBy: string;
  decisionNote: string | null;
  at: string;
};
const FILTERS = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

export default function CorrectionQueueScreen() {
  const [status, setStatus] = useState("pending");
  const list = useGet<Item[]>(`${BASE}/corrections/queue?status=${status}`, [status]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Record corrections"
        intro="Staff ask for a detail on their record to be changed. Approving applies the change to the staff profile straight away and tells the person. You cannot decide a request about your own record."
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {FILTERS.map((f) => (
          <Chip key={f.id} on={status === f.id} onClick={() => setStatus(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      <Loaded q={list} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <Item r={r} onDone={list.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Item({ r, onDone }: { r: Item; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  return (
    <Card title={`${r.person}: ${r.field}`}>
      <p className="text-sm">
        <ToneBadge text={words(r.status)} tone={tone(r.status)} /> {when(r.at)}
      </p>
      <p className="mt-1 text-sm">
        {r.oldValue || "Blank"} → <strong>{r.newValue}</strong>
      </p>
      <p className="text-sm">{r.evidenceNote}</p>
      {r.evidenceUrl && (
        <p className="text-sm">
          <a className="underline" href={r.evidenceUrl} target="_blank" rel="noopener noreferrer">
            Open the evidence
          </a>
        </p>
      )}
      {r.status !== "pending" && (
        <p className="text-sm text-ink/70">
          {r.decidedBy}
          {r.decisionNote ? `: ${r.decisionNote}` : ""}
        </p>
      )}
      {r.status === "pending" && (
        <div className="mt-2 space-y-2">
          <Field
            label="Note to the person"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
            hint="Required when rejecting."
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/corrections/${r.id}/decide`,
                  "POST",
                  { decision: "approve", note },
                  "Applied to the record.",
                )
              }
            >
              Approve and apply
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Say why you are rejecting."
              onClick={() =>
                void act.run(
                  `${BASE}/corrections/${r.id}/decide`,
                  "POST",
                  { decision: "reject", note },
                  "Rejected.",
                )
              }
            >
              Reject
            </ActionButton>
          </div>
          <Hint>
            Hire date and contract type should be checked against the signed contract before
            approving.
          </Hint>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
