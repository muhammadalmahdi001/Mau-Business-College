// B2 APP-011 (staff) — approve or reject applicants' correction requests.
// Routes called: GET /registry-b2-applicant/corrections/queue, POST /registry-b2-applicant/corrections/:id/decide
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader } from "../ui57";

const BASE = "/registry-b2-applicant";
type Row = {
  id: string;
  refNumber: string;
  applicant: string;
  label: string;
  oldValue: string | null;
  newValue: string;
  reason: string;
  createdAt: string;
};

export default function AdmissionsCorrectionsScreen() {
  const q = useGet<Row[]>(`${BASE}/corrections/queue`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Correction requests"
        intro="Check the change against the applicant's documents. Approving applies it to the application and records who did it."
      />
      <Loaded q={q} empty={<Empty>No corrections are waiting.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No corrections are waiting.</Empty>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => (
                <Item key={r.id} row={r} onDone={q.reload} />
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function Item({ row, onDone }: { row: Row; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  return (
    <Card title={`${row.applicant} · ${row.refNumber}`}>
      <p className="text-sm">
        <strong>{row.label}</strong>: {row.oldValue || "(blank)"} → <strong>{row.newValue}</strong>
      </p>
      <p className="text-xs text-ink/65">
        {row.reason} · {when(row.createdAt)}
      </p>
      <div className="mt-2 space-y-2">
        <Field
          label="Note to the applicant (needed to reject)"
          value={note}
          onChange={setNote}
          max={400}
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/corrections/${row.id}/decide`,
                "POST",
                { approve: true, note: note || undefined },
                "Applied.",
              )
            }
          >
            Approve and apply
          </button>
          <button
            type="button"
            disabled={act.busy || note.trim().length < 5}
            className="min-h-[44px] border border-red-700 px-4 text-red-700 disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/corrections/${row.id}/decide`,
                "POST",
                { approve: false, note },
                "Rejected and the applicant told.",
              )
            }
          >
            Reject
          </button>
        </div>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
