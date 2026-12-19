// B2 ADS-006 — every open information request across applicants, with overdue first and a reminder run.
// Routes called: GET /registry-b2-applicant/info-requests/desk, POST /registry-b2-applicant/info-requests/remind, POST /registry-b2-applicant/info-requests/:id/cancel
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Figure, FigureRow, TwoStep, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import ApplicantFilePanel from "./ApplicantFilePanel";

const BASE = "/registry-b2-applicant";
type Row = {
  id: string;
  applicationId: string;
  refNumber: string;
  applicant: string;
  status: string;
  dueAt: string | null;
  overdue: boolean;
  items: { id: string; label: string; status: string }[];
};

export default function AdmissionsInfoRequestsScreen() {
  const q = useGet<Row[]>(`${BASE}/info-requests/desk`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [why, setWhy] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Information requests"
        intro="What applicants have been asked for, who has answered, and what is overdue."
        actions={
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/info-requests/remind`,
                "POST",
                undefined,
                "Reminders sent to applicants whose requests are due soon.",
              )
            }
          >
            Send due reminders
          </button>
        }
      />
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>No open requests.</Empty>}>
        {(rows) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Open" value={rows.length} />
              <Figure
                label="Overdue"
                value={rows.filter((r) => r.overdue).length}
                tone={rows.some((r) => r.overdue) ? "danger" : "ok"}
              />
              <Figure
                label="Answered, to check"
                value={rows.filter((r) => r.items.some((i) => i.status === "answered")).length}
                tone="warn"
              />
            </FigureRow>
            {rows.length === 0 ? (
              <Empty>No open requests.</Empty>
            ) : (
              rows.map((r) => (
                <Card
                  key={r.id}
                  title={`${r.applicant} · ${r.refNumber}`}
                  tone={r.overdue ? "danger" : undefined}
                  action={
                    <ToneBadge
                      text={r.overdue ? "Overdue" : r.dueAt ? `Due ${day(r.dueAt)}` : "No due date"}
                      tone={r.overdue ? "danger" : "neutral"}
                    />
                  }
                >
                  <ul className="text-sm">
                    {r.items.map((i) => (
                      <li key={i.id}>
                        {i.label} · {i.status}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      className="min-h-[44px] border border-navy px-3 text-navy"
                      onClick={() => setOpen(open === r.applicationId ? "" : r.applicationId)}
                    >
                      {open === r.applicationId ? "Hide the file" : "Open the file"}
                    </button>
                    <TwoStep
                      label="Cancel this request"
                      sure="Yes, cancel"
                      danger
                      disabled={why.trim().length < 5 || act.busy}
                      onYes={() =>
                        void act.run(
                          `${BASE}/info-requests/${r.id}/cancel`,
                          "POST",
                          { reason: why },
                          "Request cancelled.",
                        )
                      }
                    />
                  </div>
                  {open === r.applicationId && (
                    <div className="mt-3">
                      <ApplicantFilePanel id={r.applicationId} />
                    </div>
                  )}
                </Card>
              ))
            )}
            <Field
              label="Reason (needed to cancel a request)"
              value={why}
              onChange={setWhy}
              max={300}
            />
          </div>
        )}
      </Loaded>
    </div>
  );
}
