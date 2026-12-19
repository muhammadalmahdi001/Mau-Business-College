// Routes called: GET /registry-b6-qms/incidents, /incidents/evidence; POST /incidents, /incidents/:id/update|mitigate|resolve
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Check, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Horizontal, Item, inputDate, useDo } from "../b6shared/b6kit";
import { downloadFrom } from "../../../lib/api";

const BASE = "/registry-b6-qms";
type Inc = {
  id: string;
  code: string;
  service: string;
  serviceLabel: string;
  severity: string;
  startedAt: string;
  resolvedAt: string | null;
  impact: string;
  learnersAffected: number;
  assessmentAffected: boolean;
  rootCause: string | null;
  mitigation: string | null;
  status: string;
  state: string;
  reportedBy: string;
  hours: number;
  limitHours: number;
  breached: boolean;
  hoursLeft: number;
};
type Board = {
  items: Inc[];
  availability: { service: string; label: string; pct: number; incidents: number }[];
  target: number;
  services: { id: string; label: string }[];
  severities: { id: string; label: string; resolveHours: number }[];
  canWork: boolean;
  tally: { open: number; breached: number; learners30: number; assessments30: number };
};
const sev = (s: string) =>
  (s === "critical" ? "danger" : s === "major" ? "warn" : "neutral") as
    | "danger"
    | "warn"
    | "neutral";

export default function IncidentsPanel() {
  const q = useGet<Board>(`${BASE}/incidents`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure
              label="Open now"
              value={d.tally.open}
              tone={d.tally.open ? "warn" : undefined}
            />
            <Figure
              label="Past their target"
              value={d.tally.breached}
              tone={d.tally.breached ? "danger" : undefined}
            />
            <Figure label="Learners affected, 30 days" value={d.tally.learners30} />
            <Figure label="Assessments affected, 30 days" value={d.tally.assessments30} />
          </FigureRow>
          <Card title={`Availability over 30 days (target ${d.target}%)`}>
            <div className="space-y-1">
              {d.availability.map((a) => (
                <Horizontal
                  key={a.service}
                  label={`${a.label}: ${a.pct}%${a.incidents ? ` · ${a.incidents} incident(s)` : ""}`}
                  pct={a.pct}
                />
              ))}
            </div>
          </Card>
          <div className="flex flex-wrap gap-3">
            {d.canWork && (
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Log an incident"}
              </ActionButton>
            )}
            <ActionButton
              kind="plain"
              onClick={() =>
                void downloadFrom(
                  `${BASE}/incidents/evidence?from=${encodeURIComponent(new Date(Date.now() - 365 * 86_400_000).toISOString())}&to=${encodeURIComponent(new Date().toISOString())}`,
                  "odel-incidents.txt",
                )
              }
            >
              Download a year of evidence
            </ActionButton>
          </div>
          {adding && (
            <Open
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No incidents logged.</Empty>}
          {d.items.map((i) => (
            <Item
              key={i.id}
              title={`${i.serviceLabel} — ${i.code}`}
              sub={`Started ${when(i.startedAt)}${i.resolvedAt ? `, resolved ${when(i.resolvedAt)}` : ""} · reported by ${i.reportedBy}`}
              badges={
                <>
                  <ToneBadge text={i.severity} tone={sev(i.severity)} />
                  <ToneBadge
                    text={
                      i.status === "resolved"
                        ? `Resolved in ${i.hours}h`
                        : i.breached
                          ? `Past target (${i.hours}h of ${i.limitHours}h)`
                          : `${i.hoursLeft}h left to target`
                    }
                    tone={
                      i.status === "resolved"
                        ? i.breached
                          ? "warn"
                          : "ok"
                        : i.breached
                          ? "danger"
                          : "neutral"
                    }
                  />
                  {i.assessmentAffected && <ToneBadge text="Assessment affected" tone="warn" />}
                </>
              }
              actions={
                d.canWork && i.status !== "resolved" ? (
                  <>
                    {i.status === "open" && (
                      <button
                        type="button"
                        className="min-h-[44px] text-sm underline"
                        onClick={() => setOpen(open === `m${i.id}` ? null : `m${i.id}`)}
                      >
                        Service restored for now
                      </button>
                    )}
                    <button
                      type="button"
                      className="min-h-[44px] text-sm underline"
                      onClick={() => setOpen(open === `r${i.id}` ? null : `r${i.id}`)}
                    >
                      Close incident
                    </button>
                  </>
                ) : undefined
              }
            >
              <p>
                {i.impact} <span className="text-ink/70">({i.learnersAffected} learners)</span>
              </p>
              {i.rootCause && <p className="text-ink/70">Cause: {i.rootCause}</p>}
              {i.mitigation && <p className="text-ink/70">Fix: {i.mitigation}</p>}
              {open === `m${i.id}` && (
                <Mitigate
                  i={i}
                  done={() => {
                    setOpen(null);
                    q.reload();
                  }}
                />
              )}
              {open === `r${i.id}` && (
                <Resolve
                  i={i}
                  done={() => {
                    setOpen(null);
                    q.reload();
                  }}
                />
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Mitigate({ i, done }: { i: Inc; done: () => void }) {
  const [n, setN] = useState("");
  const act = useDo(done);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <Field label="What was done to restore service" value={n} onChange={setN} max={1000} />
      <ActionButton
        busy={act.busy}
        disabled={n.trim().length < 15}
        why="Write at least 15 characters."
        onClick={() =>
          void act.run(`${BASE}/incidents/${i.id}/mitigate`, "POST", { note: n }, "Recorded.")
        }
      >
        Save
      </ActionButton>
    </div>
  );
}
function Resolve({ i, done }: { i: Inc; done: () => void }) {
  const [at, setAt] = useState(inputDate(0));
  const [rc, setRc] = useState("");
  const [mit, setMit] = useState(i.mitigation ?? "");
  const [an, setAn] = useState("");
  const act = useDo(done);
  const needRc = i.severity !== "minor";
  const why =
    needRc && rc.trim().length < 30
      ? "Major and critical incidents need a root cause (30+ characters)."
      : mit.trim().length < 15
        ? "Say what restored the service (15+ characters)."
        : i.assessmentAffected && an.trim().length < 20
          ? "An assessment was affected. Say what was done for learners (20+ characters)."
          : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <DateBox label="Resolved on" value={at} onChange={setAt} />
      <Field label="Root cause" area rows={2} value={rc} onChange={setRc} max={2000} />
      <Field label="What restored the service" value={mit} onChange={setMit} max={1500} />
      {i.assessmentAffected && (
        <Field
          label="What was done for affected learners"
          area
          rows={2}
          value={an}
          onChange={setAn}
          max={1000}
        />
      )}
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/incidents/${i.id}/resolve`,
            "POST",
            {
              resolvedAt: new Date(`${at}T${new Date().toTimeString().slice(0, 8)}`).toISOString(),
              rootCause: rc,
              mitigation: mit,
              assessmentNote: an || undefined,
            },
            "Incident closed.",
          )
        }
      >
        Close incident
      </ActionButton>
    </div>
  );
}
function Open({ d, done }: { d: Board; done: () => void }) {
  const [f, setF] = useState({
    service: "lms",
    severity: "minor",
    date: inputDate(0),
    impact: "",
    learners: "0",
    assessment: false,
  });
  const act = useDo(done);
  const lim = d.severities.find((s) => s.id === f.severity)?.resolveHours;
  const why =
    f.impact.trim().length < 20
      ? "Describe what learners and staff could not do (20+ characters)."
      : "";
  return (
    <Card title="Log an incident">
      {act.view}
      {f.severity === "critical" && (
        <Banner tone="warn" title="Critical">
          The Principal and QA Officer are told at once.
        </Banner>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Service"
          value={f.service}
          options={d.services}
          onChange={(v) => setF({ ...f, service: v })}
        />
        <SelectField
          label="Severity"
          value={f.severity}
          options={d.severities.map((s) => ({
            id: s.id,
            label: `${s.label} (fix within ${s.resolveHours}h)`,
          }))}
          onChange={(v) => setF({ ...f, severity: v })}
        />
        <DateBox label="Started" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
      </div>
      <Field
        label="What could people not do?"
        area
        rows={2}
        value={f.impact}
        onChange={(v) => setF({ ...f, impact: v })}
        max={1500}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberBox
          label="Learners affected"
          value={f.learners}
          onChange={(v) => setF({ ...f, learners: v })}
        />
        <Check
          label="An assessment was affected"
          checked={f.assessment}
          onChange={(v) => setF({ ...f, assessment: v })}
        />
      </div>
      <p className="text-xs text-ink/60">Target: resolved within {lim} hours.</p>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/incidents`,
            "POST",
            {
              service: f.service,
              severity: f.severity,
              startedAt: new Date(
                `${f.date}T${new Date().toTimeString().slice(0, 8)}`,
              ).toISOString(),
              impact: f.impact,
              learnersAffected: Number(f.learners),
              assessmentAffected: f.assessment,
            },
            "Logged.",
          )
        }
      >
        Log it
      </ActionButton>
    </Card>
  );
}
