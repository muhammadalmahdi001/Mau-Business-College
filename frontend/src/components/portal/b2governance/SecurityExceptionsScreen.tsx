// B2 BRD-015 / BRD-018 — time-limited security control exceptions: request, approve with an expiry, revoke, close.
// Routes called: GET /registry-b2-governance/security-exceptions, POST /security-exceptions, POST /:id/approve, /reject, /revoke, /close, /expire-due
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
const RISKS: [string, string][] = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["critical", "Critical"],
];
type Ex = {
  id: string;
  caseNumber: string;
  title: string;
  controlAffected: string;
  riskLevel: string;
  maxDays: number;
  justification: string;
  compensatingControls: string;
  status: string;
  requestedBy: string;
  decidedBy: string;
  decisionNote: string | null;
  expiresAt: string | null;
  label: string;
  daysLeft: number | null;
};
const tone = (s: string) =>
  (s === "approved"
    ? "ok"
    : s === "requested"
      ? "warn"
      : s === "rejected" || s === "revoked" || s === "expired"
        ? "danger"
        : "neutral") as "ok" | "warn" | "danger" | "neutral";

export default function SecurityExceptionsScreen() {
  const q = useGet<Ex[]>(`${BASE}/security-exceptions`);
  const act = useAction(q.reload);
  const [f, setF] = useState({ title: "", control: "", risk: "medium", why: "", comp: "" });
  const [dates, setDates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Security exceptions"
        intro="A control may be switched off only for a stated reason, with a safeguard in its place and an end date. When the date passes the exception lapses by itself."
      />
      <Notice msg={act.msg} err={act.err} />
      <Card title="Ask for an exception">
        <div className="space-y-2">
          <Field
            label="What is the exception for?"
            value={f.title}
            onChange={set("title")}
            max={160}
          />
          <Field
            label="Which control is affected"
            value={f.control}
            onChange={set("control")}
            max={160}
          />
          <label className="block text-sm font-medium">
            Risk level
            <select
              className="input mt-1 block"
              value={f.risk}
              onChange={(e) => set("risk")(e.target.value)}
            >
              {RISKS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Why it is needed"
            value={f.why}
            onChange={set("why")}
            area
            rows={3}
            max={3000}
          />
          <Field
            label="What protects us in the meantime"
            value={f.comp}
            onChange={set("comp")}
            area
            rows={3}
            max={3000}
          />
          <button
            type="button"
            disabled={
              act.busy || !f.title.trim() || !f.control.trim() || !f.why.trim() || !f.comp.trim()
            }
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={async () => {
              if (
                await act.run(
                  `${BASE}/security-exceptions`,
                  "POST",
                  {
                    title: f.title,
                    controlAffected: f.control,
                    riskLevel: f.risk,
                    justification: f.why,
                    compensatingControls: f.comp,
                  },
                  "Sent to the Principal for a decision.",
                )
              )
                setF({ title: "", control: "", risk: "medium", why: "", comp: "" });
            }}
          >
            Send request
          </button>
        </div>
      </Card>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={act.busy}
          className="min-h-[44px] border border-line px-3"
          onClick={() =>
            void act.run(
              `${BASE}/security-exceptions/expire-due`,
              "POST",
              undefined,
              "Lapsed exceptions closed.",
            )
          }
        >
          Close any that have passed their date
        </button>
      </div>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No exceptions on record.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((e) => (
                <li key={e.id} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {e.caseNumber} · {e.title} <ToneBadge text={e.label} tone={tone(e.status)} />{" "}
                    <ToneBadge
                      text={`${e.riskLevel} risk`}
                      tone={
                        e.riskLevel === "critical" || e.riskLevel === "high" ? "danger" : "neutral"
                      }
                    />
                  </p>
                  <p className="text-xs text-ink/70">
                    Control: {e.controlAffected} · asked by {e.requestedBy}
                    {e.decidedBy && ` · decided by ${e.decidedBy}`}
                    {e.expiresAt && ` · ends ${when(e.expiresAt)}`}
                    {e.daysLeft !== null && e.status === "approved"
                      ? ` (${e.daysLeft} day${e.daysLeft === 1 ? "" : "s"} left)`
                      : ""}
                  </p>
                  <p className="mt-1">
                    <b>Why:</b> {e.justification}
                  </p>
                  <p>
                    <b>Safeguard:</b> {e.compensatingControls}
                  </p>
                  {e.decisionNote && (
                    <p>
                      <b>Decision note:</b> {e.decisionNote}
                    </p>
                  )}
                  {e.status === "requested" && (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="text-xs font-medium">
                        End date (at most {e.maxDays} days)
                        <input
                          type="date"
                          className="input mt-1 block"
                          value={dates[e.id] ?? ""}
                          onChange={(ev) => setDates({ ...dates, [e.id]: ev.target.value })}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Note
                        <input
                          className="input mt-1 block w-64"
                          maxLength={600}
                          value={notes[e.id] ?? ""}
                          onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={act.busy || !dates[e.id] || !(notes[e.id] ?? "").trim()}
                        className="min-h-[44px] bg-navy px-3 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/security-exceptions/${e.id}/approve`,
                            "POST",
                            { expiresAt: new Date(dates[e.id]).toISOString(), note: notes[e.id] },
                            "Approved until the end date.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={act.busy || !(notes[e.id] ?? "").trim()}
                        className="min-h-[44px] border border-red-300 px-3 text-red-800 disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/security-exceptions/${e.id}/reject`,
                            "POST",
                            { note: notes[e.id] },
                            "Rejected.",
                          )
                        }
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {e.status === "approved" && (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="text-xs font-medium">
                        Reason to end it early
                        <input
                          className="input mt-1 block w-64"
                          maxLength={400}
                          value={notes[e.id] ?? ""}
                          onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={act.busy || !(notes[e.id] ?? "").trim()}
                        className="min-h-[44px] border border-red-300 px-3 text-red-800 disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/security-exceptions/${e.id}/revoke`,
                            "POST",
                            { reason: notes[e.id] },
                            "Revoked. The control is back in force.",
                          )
                        }
                      >
                        Revoke now
                      </button>
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] border border-line px-3"
                        onClick={() =>
                          void act.run(
                            `${BASE}/security-exceptions/${e.id}/close`,
                            "POST",
                            undefined,
                            "Closed. The control is back in force.",
                          )
                        }
                      >
                        Close — no longer needed
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
