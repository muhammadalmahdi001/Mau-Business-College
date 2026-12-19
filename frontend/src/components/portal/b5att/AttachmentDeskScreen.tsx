// B5 ATT-011 workplace visit records, ATT-012 incident escalation.
// Routes called: GET /registry-b5-att/attachment-desk/options|schedule|incidents|placements/:id/visits; POST /attachment-desk/placements/:id/visits,
// /attachment-desk/visits/:id/follow-up, /attachment-desk/placements/:id/incidents, /attachment-desk/incidents/:id/escalate|resolve|close
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b5-att";
type Pl = {
  id: string;
  student: string;
  studentNumber: string;
  employer: string;
  supervisor: string | null;
  startDate: string;
  endDate: string;
  status: string;
};
type Opts = {
  modes: { id: string; label: string }[];
  checks: { id: string; label: string }[];
  kinds: { id: string; label: string }[];
  severities: { id: string; label: string }[];
  escalateHours: Record<string, number | null>;
  canLog: boolean;
  canResolveSerious: boolean;
  placements: Pl[];
};
type Sched = Pl & {
  visits: number;
  clock: { state: string; dueBy: string | null; lastVisit: string | null };
  openFollowUps: number;
  lastOutcome: string | null;
};
type Visit = {
  id: string;
  visitedAt: string;
  mode: string;
  visitor: string;
  summary: string;
  checks: Record<string, boolean>;
  outcome: string;
  followUpBy: string | null;
  followUpDone: boolean;
  followUpNote: string | null;
};
type Inc = {
  id: string;
  code: string;
  placement: Pl | null;
  kind: string;
  severity: string;
  description: string;
  occurredAt: string;
  status: string;
  reportedBy: string;
  clock: { state: string; hoursLeft: number | null };
  escalateDue: string | null;
  escalatedToRole: string | null;
  escalatedAt: string | null;
  escalatedBy: string;
  escalationNote: string | null;
  resolution: string | null;
  resolvedBy: string;
  resolvedAt: string | null;
  closedAt: string | null;
};
const CLOCK: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  on_track: "ok",
  due_soon: "warn",
  overdue: "danger",
  not_required: "neutral",
};
const OUT: Record<string, "ok" | "warn" | "danger"> = {
  satisfactory: "ok",
  concerns: "warn",
  unsafe: "danger",
};
const SEV: Record<string, "neutral" | "warn" | "danger"> = {
  minor: "neutral",
  serious: "warn",
  critical: "danger",
};
const ROLE: Record<string, string> = {
  REGISTRAR: "Registrar",
  DEPUTY_PRINCIPAL: "Deputy Principal",
  PRINCIPAL: "Principal",
};

export default function AttachmentDeskScreen() {
  const opts = useGet<Opts>(`${BASE}/attachment-desk/options`);
  const [tab, setTab] = useState("visits");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attachment desk"
        intro="Keep every active placement covered by workplace visits, and make sure incidents reach the right senior officer in time. A visit's outcome comes from the checks you tick, not from a free choice."
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Attachment desk"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "visits", label: "Workplace visits" },
                { id: "incidents", label: "Incidents" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "visits" ? <Visits o={o} /> : <Incidents o={o} />}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}
function Visits({ o }: { o: Opts }) {
  const q = useGet<{
    items: Sched[];
    tally: { overdue: number; dueSoon: number; followUps: number };
  }>(`${BASE}/attachment-desk/schedule`);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {(d) => {
          const cols: Column<Sched>[] = [
            {
              key: "s",
              head: "Student",
              cell: (p) => (
                <button
                  type="button"
                  className="min-h-[44px] text-left underline"
                  onClick={() => setSel(p.id)}
                >
                  {p.student}
                  <br />
                  <span className="text-xs no-underline">
                    {p.studentNumber} · {p.employer}
                  </span>
                </button>
              ),
              sort: (p) => p.student,
            },
            {
              key: "p",
              head: "Placement",
              cell: (p) => `${day(p.startDate)} to ${day(p.endDate)}`,
            },
            {
              key: "v",
              head: "Visits",
              cell: (p) => p.visits,
              align: "right",
              sort: (p) => p.visits,
            },
            {
              key: "l",
              head: "Last outcome",
              cell: (p) =>
                p.lastOutcome ? (
                  <ToneBadge text={words(p.lastOutcome)} tone={OUT[p.lastOutcome] ?? "neutral"} />
                ) : (
                  "—"
                ),
            },
            {
              key: "d",
              head: "Next visit",
              cell: (p) => (
                <span>
                  {p.clock.dueBy ? day(p.clock.dueBy) : "Covered"}{" "}
                  <ToneBadge text={words(p.clock.state)} tone={CLOCK[p.clock.state] ?? "neutral"} />
                </span>
              ),
              sort: (p) => p.clock.dueBy ?? "",
            },
            { key: "f", head: "Follow-ups", cell: (p) => p.openFollowUps || "—", align: "right" },
          ];
          return (
            <>
              <FigureRow>
                <Figure label="Visits overdue" value={d.tally.overdue} />
                <Figure label="Due within a week" value={d.tally.dueSoon} />
                <Figure label="Open follow-ups" value={d.tally.followUps} />
              </FigureRow>
              <Hint>
                A placement of 8 weeks or more needs a first visit within 4 weeks, then one at least
                every 6 weeks. Shorter placements need one visit.
              </Hint>
              <DataTable
                caption="Active placements"
                columns={cols}
                rows={d.items}
                rowKey={(p) => p.id}
                empty="No active placements."
              />
            </>
          );
        }}
      </Loaded>
      {sel && (
        <PlacementVisits
          key={sel}
          id={sel}
          o={o}
          onClose={() => setSel(null)}
          onChanged={q.reload}
        />
      )}
    </div>
  );
}
function PlacementVisits({
  id,
  o,
  onClose,
  onChanged,
}: {
  id: string;
  o: Opts;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<{ items: Visit[] }>(`${BASE}/attachment-desk/placements/${id}/visits`);
  const pl = o.placements.find((p) => p.id === id);
  const [adding, setAdding] = useState(false);
  return (
    <Card
      title={`${pl?.student ?? "Placement"} at ${pl?.employer ?? ""}`}
      action={
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
          Close
        </button>
      }
    >
      {o.canLog && !adding && (
        <ActionButton onClick={() => setAdding(true)}>Record a visit</ActionButton>
      )}
      {adding && (
        <VisitForm
          id={id}
          o={o}
          pl={pl}
          onCancel={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            q.reload();
            onChanged();
          }}
        />
      )}
      <Loaded q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <div className="mt-3">
              <Empty>No visits recorded yet.</Empty>
            </div>
          ) : (
            <ul className="mt-3 space-y-3">
              {d.items.map((v) => (
                <li key={v.id}>
                  <VisitCard
                    v={v}
                    o={o}
                    onDone={() => {
                      q.reload();
                      onChanged();
                    }}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Card>
  );
}
function VisitForm({
  id,
  o,
  pl,
  onCancel,
  onDone,
}: {
  id: string;
  o: Opts;
  pl?: Pl;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    date: new Date().toISOString().slice(0, 10),
    mode: "on_site",
    summary: "",
    follow: "",
  });
  const [c, setC] = useState<Record<string, boolean>>({
    supervisorMet: true,
    safetyOk: true,
    tasksMatchPlan: true,
    logbookReviewed: true,
    studentInterviewed: true,
  });
  const act = useAction(onDone);
  const fails = !c.safetyOk
    ? "unsafe"
    : [c.supervisorMet, c.tasksMatchPlan, c.logbookReviewed, c.studentInterviewed].filter((x) => !x)
          .length >= 2
      ? "concerns"
      : "satisfactory";
  const why =
    f.summary.trim().length < 40
      ? `Write what you saw and discussed (${f.summary.trim().length}/40).`
      : fails !== "satisfactory" && !f.follow
        ? "Choose a follow-up date."
        : "";
  return (
    <form className="mt-3 max-w-2xl space-y-3 border-t pt-3" onSubmit={(e) => e.preventDefault()}>
      <DateBox label="Date of the visit" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
      <SelectField
        label="How was it done?"
        value={f.mode}
        onChange={(v) => setF({ ...f, mode: v })}
        options={o.modes}
      />
      <fieldset>
        <legend className="text-sm font-medium">What you found</legend>
        {o.checks.map((k) => (
          <label key={k.id} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={c[k.id]}
              onChange={(e) => setC({ ...c, [k.id]: e.target.checked })}
            />{" "}
            {k.label}
          </label>
        ))}
      </fieldset>
      <Banner tone={OUT[fails]} title={`Outcome: ${words(fails)}`}>
        {fails === "unsafe"
          ? "The Principal and Registrar will be told. A follow-up within 14 days is required."
          : fails === "concerns"
            ? "Two or more checks failed. A follow-up within 30 days is required."
            : "Nothing to follow up."}
      </Banner>
      <Field
        label="Summary"
        value={f.summary}
        onChange={(v) => setF({ ...f, summary: v })}
        area
        rows={4}
        max={4000}
        hint="What you saw and discussed. At least 40 characters."
      />
      {fails !== "satisfactory" && (
        <DateBox
          label={`Follow-up by (within ${fails === "unsafe" ? 14 : 30} days)`}
          value={f.follow}
          onChange={(v) => setF({ ...f, follow: v })}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/attachment-desk/placements/${id}/visits`,
              "POST",
              {
                visitedAt: new Date(`${f.date}T12:00:00`).toISOString(),
                mode: f.mode,
                summary: f.summary,
                checks: c,
                followUpBy:
                  fails !== "satisfactory" && f.follow
                    ? new Date(`${f.follow}T12:00:00`).toISOString()
                    : null,
              },
              "Visit recorded.",
            )
          }
        >
          Save the visit
        </ActionButton>
        <ActionButton kind="plain" onClick={onCancel}>
          Cancel
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
      {pl && (
        <Hint>
          Placement {day(pl.startDate)} to {day(pl.endDate)}.
        </Hint>
      )}
    </form>
  );
}
function VisitCard({ v, o, onDone }: { v: Visit; o: Opts; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  return (
    <Card
      title={`${day(v.visitedAt)} · ${words(v.mode)} · ${v.visitor}`}
      action={<ToneBadge text={words(v.outcome)} tone={OUT[v.outcome] ?? "neutral"} />}
    >
      <p className="text-sm">{v.summary}</p>
      <p className="mt-1 text-xs text-ink/70">
        {o.checks
          .filter((k) => !v.checks[k.id])
          .map((k) => `✗ ${k.label}`)
          .join(" · ") || "All checks passed."}
      </p>
      {v.followUpBy &&
        (v.followUpDone ? (
          <Banner tone="ok" title="Follow-up done">
            {v.followUpNote}
          </Banner>
        ) : (
          <div className="mt-2 space-y-2">
            <Banner tone="warn" title={`Follow-up due ${day(v.followUpBy)}`} />
            {o.canLog && (
              <div className="flex flex-wrap items-end gap-3">
                <Field
                  label="What was done"
                  value={note}
                  onChange={setNote}
                  max={2000}
                  hint="At least 20 characters."
                />
                <ActionButton
                  busy={act.busy}
                  disabled={note.trim().length < 20}
                  why="Write at least 20 characters."
                  onClick={() =>
                    void act.run(
                      `${BASE}/attachment-desk/visits/${v.id}/follow-up`,
                      "POST",
                      { note },
                      "Follow-up recorded.",
                    )
                  }
                >
                  Mark done
                </ActionButton>
                <Notice msg={act.msg} err={act.err} />
              </div>
            )}
          </div>
        ))}
    </Card>
  );
}
function Incidents({ o }: { o: Opts }) {
  const [scope, setScope] = useState("open");
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const q = useGet<{
    items: Inc[];
    tally: { open: number; overdue: number; awaitingSenior: number };
  }>(`${BASE}/attachment-desk/incidents?scope=${scope}`, [scope]);
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {(d) => (
          <FigureRow>
            <Figure label="Open incidents" value={d.tally.open} />
            <Figure label="Escalation overdue" value={d.tally.overdue} />
            <Figure label="With a senior officer" value={d.tally.awaitingSenior} />
          </FigureRow>
        )}
      </Loaded>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label="Show"
          value={scope}
          onChange={(v) => {
            setScope(v);
            setSel(null);
          }}
          options={[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved, waiting to close" },
            { id: "all", label: "All" },
          ]}
        />
        {o.canLog && (
          <ActionButton onClick={() => setAdding(true)}>Report an incident</ActionButton>
        )}
      </div>
      {adding && (
        <ReportForm
          o={o}
          onCancel={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            q.reload();
          }}
        />
      )}
      <Loaded q={q}>
        {(d) => {
          const cols: Column<Inc>[] = [
            {
              key: "c",
              head: "Incident",
              cell: (i) => (
                <button
                  type="button"
                  className="min-h-[44px] text-left underline"
                  onClick={() => setSel(i.id)}
                >
                  {i.code}
                  <br />
                  <span className="text-xs no-underline">
                    {i.placement?.student} · {o.kinds.find((k) => k.id === i.kind)?.label}
                  </span>
                </button>
              ),
              sort: (i) => i.code,
            },
            {
              key: "v",
              head: "Severity",
              cell: (i) => (
                <ToneBadge text={words(i.severity)} tone={SEV[i.severity] ?? "neutral"} />
              ),
              sort: (i) => i.severity,
            },
            {
              key: "s",
              head: "Status",
              cell: (i) => (
                <span>
                  {words(i.status)}
                  {i.status === "escalated" && i.escalatedToRole
                    ? ` to ${ROLE[i.escalatedToRole] ?? i.escalatedToRole}`
                    : ""}
                  {i.clock.state === "overdue" ? (
                    <ToneBadge
                      text={`escalation ${-(i.clock.hoursLeft ?? 0)}h late`}
                      tone="danger"
                    />
                  ) : i.clock.state === "on_time" ? (
                    <ToneBadge text={`${i.clock.hoursLeft}h to escalate`} tone="warn" />
                  ) : null}
                </span>
              ),
            },
            {
              key: "o",
              head: "Happened",
              cell: (i) => when(i.occurredAt),
              sort: (i) => i.occurredAt,
            },
          ];
          return (
            <DataTable
              caption="Incidents"
              columns={cols}
              rows={d.items}
              rowKey={(i) => i.id}
              empty="No incidents in this view."
            />
          );
        }}
      </Loaded>
      {sel && (
        <IncidentCard
          key={sel}
          id={sel}
          list={q.data?.items ?? []}
          o={o}
          onClose={() => setSel(null)}
          onChanged={q.reload}
        />
      )}
    </div>
  );
}
function ReportForm({
  o,
  onCancel,
  onDone,
}: {
  o: Opts;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    pl: "",
    kind: "",
    sev: "",
    desc: "",
    at: new Date().toISOString().slice(0, 16),
  });
  const act = useAction(onDone);
  const why = !f.pl
    ? "Choose the placement."
    : !f.kind
      ? "Choose what happened."
      : !f.sev
        ? "Choose how serious it is."
        : f.desc.trim().length < 30
          ? `Describe it (${f.desc.trim().length}/30).`
          : "";
  const hrs = f.sev ? o.escalateHours[f.sev] : null;
  return (
    <form className="max-w-2xl space-y-3 border p-3" onSubmit={(e) => e.preventDefault()}>
      <SelectField
        label="Placement"
        value={f.pl}
        onChange={(v) => setF({ ...f, pl: v })}
        blank="Choose…"
        options={o.placements.map((p) => ({ id: p.id, label: `${p.student} · ${p.employer}` }))}
      />
      <SelectField
        label="What happened"
        value={f.kind}
        onChange={(v) => setF({ ...f, kind: v })}
        blank="Choose…"
        options={o.kinds}
      />
      <SelectField
        label="How serious"
        value={f.sev}
        onChange={(v) => setF({ ...f, sev: v })}
        blank="Choose…"
        options={o.severities}
        hint={
          f.kind === "harassment"
            ? "Harassment is always at least serious."
            : hrs
              ? `You must escalate within ${hrs} hours.`
              : "Minor incidents are handled at this desk."
        }
      />
      <Field
        label="When it happened"
        type="datetime-local"
        value={f.at}
        onChange={(v) => setF({ ...f, at: v })}
      />
      <Field
        label="What happened"
        value={f.desc}
        onChange={(v) => setF({ ...f, desc: v })}
        area
        rows={4}
        max={4000}
        hint="Who, where and when. At least 30 characters."
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/attachment-desk/placements/${f.pl}/incidents`,
              "POST",
              {
                kind: f.kind,
                severity: f.sev,
                description: f.desc,
                occurredAt: new Date(f.at).toISOString(),
              },
              "Incident reported.",
            )
          }
        >
          Report it
        </ActionButton>
        <ActionButton kind="plain" onClick={onCancel}>
          Cancel
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}
function IncidentCard({
  id,
  list,
  o,
  onClose,
  onChanged,
}: {
  id: string;
  list: Inc[];
  o: Opts;
  onClose: () => void;
  onChanged: () => void;
}) {
  const i = list.find((x) => x.id === id);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onChanged();
  });
  if (!i) return null;
  const targets =
    i.severity === "critical" ? ["PRINCIPAL"] : ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL"];
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/attachment-desk/incidents/${id}/${p}`, "POST", body, ok);
  const canResolve =
    i.status === "escalated"
      ? o.canResolveSerious
      : i.status === "reported" && i.severity === "minor";
  return (
    <Card
      title={`${i.code}: ${i.placement?.student ?? ""} at ${i.placement?.employer ?? ""}`}
      action={
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
          Close
        </button>
      }
    >
      <p className="text-sm">{i.description}</p>
      <p className="mt-1 text-xs text-ink/70">
        {o.kinds.find((k) => k.id === i.kind)?.label} · {words(i.severity)} · reported by{" "}
        {i.reportedBy} · happened {when(i.occurredAt)}
      </p>
      {i.escalatedAt && (
        <p className="mt-2 text-sm">
          Escalated to {ROLE[i.escalatedToRole ?? ""] ?? i.escalatedToRole} by {i.escalatedBy} on{" "}
          {when(i.escalatedAt)}: {i.escalationNote}
        </p>
      )}
      {i.resolution && (
        <Banner tone="ok" title={`Resolved by ${i.resolvedBy} on ${when(i.resolvedAt)}`}>
          {i.resolution}
        </Banner>
      )}
      {i.status === "reported" && i.severity !== "minor" && o.canLog && (
        <div className="mt-3 space-y-3 border-t pt-3">
          {i.clock.state === "overdue" && (
            <Banner tone="danger" title="Escalation is overdue">
              It should have gone up {-(i.clock.hoursLeft ?? 0)} hours ago.
            </Banner>
          )}
          <SelectField
            label="Escalate to"
            value={to}
            onChange={setTo}
            blank="Choose…"
            options={targets.map((r) => ({ id: r, label: ROLE[r] }))}
          />
          <Field
            label="What you need from them"
            value={note}
            onChange={setNote}
            area
            rows={3}
            max={2000}
            hint="At least 20 characters."
          />
          <ActionButton
            busy={act.busy}
            disabled={!to || note.trim().length < 20}
            why="Choose who, and write at least 20 characters."
            onClick={() =>
              post("escalate", { toRole: to, note }, "Escalated. They have been notified.")
            }
          >
            Escalate
          </ActionButton>
        </div>
      )}
      {canResolve && (
        <div className="mt-3 space-y-3 border-t pt-3">
          <Field
            label="How it was resolved"
            value={note}
            onChange={setNote}
            area
            rows={3}
            max={4000}
            hint="At least 30 characters."
          />
          <ActionButton
            busy={act.busy}
            disabled={note.trim().length < 30}
            why="Write at least 30 characters."
            onClick={() => post("resolve", { resolution: note }, "Resolved.")}
          >
            Mark resolved
          </ActionButton>
        </div>
      )}
      {i.status === "resolved" && (
        <div className="mt-3">
          <TwoStep
            label="Close the incident"
            sure="Yes, close it"
            onYes={() => post("close", {}, "Closed.")}
          />
          <Hint>
            {i.severity === "critical"
              ? "Only the Principal can close a critical incident."
              : "Closing ends the record; it stays in the audit trail."}
          </Hint>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
