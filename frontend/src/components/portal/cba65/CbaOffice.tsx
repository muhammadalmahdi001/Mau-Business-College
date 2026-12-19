// A65 CBA — Competency-based assessment office: who may assess, evidence cases (independent review and legal holds), moderation sampling, practical sessions and incidents,
// how long evidence is kept, and audit exports.
// Real routes (under /registry-cba): POST /authorizations, POST /authorizations/:id/revoke, GET|POST /evidence/:id/independent-review, POST /evidence/:id/hold, GET /holds, POST /holds/:id/release,
// POST /moderation/sample, GET /moderation/assessor/:id/agreement, POST /practical-sessions, POST /practical-sessions/:id/book, POST /practical-sessions/:id/cancel, POST /practical-incidents/:id/close,
// PUT /retention/:id, POST /retention/:id/run, GET|POST /audit-exports, POST /audit-exports/:id/decide, POST /audit-exports/:id/deliver.   Also reads GET /authorizations, /practical-sessions, /practical-incidents, /evidence/stale.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp, dayOnly, dateIso } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { NumBox, Section, useResult, whole } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { AssessmentChoice } from "../grd64/grdShared";
import { useCompetencies, useProgrammes } from "../cmp64/MapPanels";
import { B } from "./cbaRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const localIso = (v: string) => (v ? new Date(v).toISOString() : "");

/** Pick a piece of evidence from the ones waiting for a decision, or from the stale list. */
export function EvidenceChoice({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const pending = useGet<unknown>("/competency-map/evidence/pending");
  const stale = useGet<unknown>(B.getEvidenceStale);
  const seen = new Map<string, string>();
  for (const e of [...rowsOf(pending.data, "items"), ...rowsOf(stale.data, "items", "evidence")]) {
    if (!str(e.id)) continue;
    const who = str(rec(e.student).fullName) || str(e.studentName);
    const what =
      str(rec(e.competency).name) || str(rec(e.competency).code) || str(e.competencyName);
    seen.set(
      str(e.id),
      `${who || "Learner"} · ${what || "evidence"} · ${clip(str(e.description), 50)}`,
    );
  }
  const options = [...seen.entries()].map(([id, label]) => ({ id, label }));
  return (
    <Choose1
      label="Which evidence?"
      value={value}
      onChange={onChange}
      options={options}
      none={
        pending.busy ? "Loading…" : options.length ? "Choose evidence…" : "No evidence is waiting"
      }
      wide
      hint="Shows evidence waiting for a decision and evidence that has gone out of date."
    />
  );
}

export function AuthorisationsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(B.getAuthorizations, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const comps = useCompetencies();
  const [user, setUser] = useState("");
  const [comp, setComp] = useState("");
  const [ref, setRef] = useState("");
  const [body, setBody] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const rows = rowsOf(list.data, "items", "authorizations");
  const nameOf = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "Assessor";
  const problem = !user
    ? "Choose the assessor."
    : !comp
      ? "Choose the competency."
      : ref.trim().length < 2
        ? "Enter the qualification reference."
        : body.trim().length < 2
          ? "Enter the awarding body."
          : !from || !to
            ? "Set both dates."
            : new Date(to) <= new Date(from)
              ? "The end date must be after the start."
              : "";
  return (
    <div className="space-y-4">
      <Banner>
        Only an assessor who holds a current qualification may judge a competency. This list is what
        the system checks before it lets someone sign off evidence.
      </Banner>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Authorised assessors">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nobody is authorised yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((a) => (
                  <li key={str(a.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{nameOf(str(a.userId))}</span>
                      <StatusPill status={str(a.status)} />
                    </div>
                    <p className="text-xs text-ink/65">
                      {comps.options.find((c) => c.id === str(a.competencyId))?.label ??
                        "Competency"}{" "}
                      · {str(a.qualificationRef)} · {str(a.awardingBody)}
                    </p>
                    <p className="text-xs text-ink/65">
                      {dayOnly(str(a.validFrom))} to {dayOnly(str(a.validTo))}
                    </p>
                    {str(a.status) === "active" && (
                      <div className="mt-2">
                        <TwoStep
                          label="Withdraw authority"
                          sure="Yes, withdraw"
                          danger
                          onYes={() =>
                            void act.run(
                              B.postAuthorizationsRevoke(str(a.id)),
                              "POST",
                              {},
                              "Authority withdrawn.",
                            )
                          }
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Authorise an assessor"
        submit="Authorise"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              B.postAuthorizations,
              "POST",
              {
                userId: user,
                competencyId: comp,
                qualificationRef: ref.trim(),
                awardingBody: body.trim(),
                validFrom: dateIso(from),
                validTo: dateIso(to),
              },
              "Assessor authorised.",
            )
          ) {
            setRef("");
            setBody("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Authorising is off because: {problem}</p>}
        <PersonPicker
          labelText="Assessor"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "EXTERNAL_EXAMINER"]}
        />
        <Choose1
          label="Competency"
          value={comp}
          onChange={setComp}
          options={comps.options}
          none={comps.busy ? "Loading…" : "Choose…"}
          wide
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Qualification reference" value={ref} onChange={setRef} max={160} />
          <Field label="Awarding body" value={body} onChange={setBody} max={160} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Valid from" type="date" value={from} onChange={setFrom} />
          <Field label="Valid until" type="date" value={to} onChange={setTo} />
        </div>
      </FormCard>
    </div>
  );
}

const REVIEW = [
  { id: "agree", label: "I agree with the assessor" },
  { id: "disagree", label: "I disagree" },
  { id: "refer", label: "Refer it on" },
];
export function EvidenceCasePanel({ canHold }: { canHold: boolean }) {
  const [id, setId] = useState("");
  const [n, setN] = useState(0);
  const reviews = useGet<unknown>(id ? B.getEvidenceIndependentReview(id) : null, [id, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [outcome, setOutcome] = useState("agree");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const rows = rowsOf(reviews.data, "items", "reviews");
  return (
    <div className="space-y-4">
      <Banner>
        An independent review is a second opinion from someone who did not assess the evidence. A
        hold stops the evidence being deleted under the retention rules while a case is open.
      </Banner>
      <EvidenceChoice value={id} onChange={setId} />
      {id && (
        <>
          <Section title="Independent reviews">
            <Loaded q={reviews}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No independent review yet.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((r, i) => (
                      <li
                        key={str(r.id) || i}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <div className="flex justify-between">
                          <StatusPill status={str(r.outcome)} />
                          <span className="text-xs text-ink/60">{stamp(str(r.createdAt))}</span>
                        </div>
                        <p className="mt-1">{str(r.note)}</p>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Record an independent review"
            submit="Save the review"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={note.trim().length < 5}
            onSubmit={async () => {
              if (
                await act.run(
                  B.postEvidenceIndependentReview(id),
                  "POST",
                  { outcome, note: note.trim() },
                  "Review recorded.",
                )
              )
                setNote("");
            }}
          >
            <Segmented name="indep" value={outcome} onChange={setOutcome} options={REVIEW} />
            <Field label="Your reasons" value={note} onChange={setNote} area rows={4} max={2000} />
            {note.trim().length < 5 && (
              <p className="text-xs text-ink/60">Saving is off until you write your reasons.</p>
            )}
          </FormCard>
          {canHold && (
            <FormCard
              title="Place a hold"
              note="The evidence cannot be erased until the hold is released."
              submit="Place the hold"
              danger
              busy={act.busy}
              disabled={reason.trim().length < 5}
              onSubmit={async () => {
                if (
                  await act.run(
                    B.postEvidenceHold(id),
                    "POST",
                    { reason: reason.trim() },
                    "Hold placed.",
                  )
                )
                  setReason("");
              }}
            >
              <Field label="Why is it being held?" value={reason} onChange={setReason} max={500} />
            </FormCard>
          )}
        </>
      )}
    </div>
  );
}

export function HoldsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(B.getHolds, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(list.data, "items", "holds");
  const live = rows.filter((r) => !str(r.releasedAt));
  return (
    <div className="space-y-3">
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Tally
        items={[
          { k: "Active holds", v: live.length, tone: live.length ? "warn" : "ok" },
          { k: "Released", v: rows.length - live.length },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No holds have ever been placed.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((h) => (
                <li key={str(h.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{str(h.reason)}</span>
                    <StatusPill status={str(h.releasedAt) ? "released" : "active"} />
                  </div>
                  <p className="text-xs text-ink/60">
                    Placed {stamp(str(h.createdAt))}
                    {str(h.releasedAt) && ` · released ${stamp(str(h.releasedAt))}`}
                  </p>
                  {!str(h.releasedAt) && (
                    <div className="mt-2">
                      <TwoStep
                        label="Release the hold"
                        sure="Yes, release"
                        onYes={() =>
                          void act.run(B.postHoldsRelease(str(h.id)), "POST", {}, "Hold released.")
                        }
                      />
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

export function ModerationSamplePanel() {
  const comps = useCompetencies();
  const dir = useDirectory();
  const [comp, setComp] = useState("");
  const [pct, setPct] = useState("20");
  const [seed, setSeed] = useState(() => new Date().toISOString().slice(0, 10));
  const draw = useResult<Rec>();
  const [assessor, setAssessor] = useState("");
  const agree = useGet<Rec>(assessor ? B.getModerationAssessorAgreement(assessor) : null, [
    assessor,
  ]);
  const p = whole(pct);
  const problem = !comp
    ? "Choose the competency."
    : p === null || p < 1 || p > 100
      ? "Percent must be 1 to 100."
      : seed.trim().length < 2
        ? "Give a draw label."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        A sample is chosen by a repeatable draw: the same label gives the same sample, so the draw
        can be shown to an auditor.
      </Banner>
      <FormCard
        title="Draw a moderation sample"
        submit="Draw the sample"
        busy={draw.busy}
        err={draw.err}
        disabled={!!problem}
        onSubmit={() =>
          draw.run(B.postModerationSample, "POST", {
            competencyId: comp,
            percent: p,
            seed: seed.trim(),
          })
        }
      >
        {problem && <p className="text-xs text-ink/60">Drawing is off because: {problem}</p>}
        <Choose1
          label="Competency"
          value={comp}
          onChange={setComp}
          options={comps.options}
          none="Choose…"
          wide
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <NumBox
            label="Share to check"
            value={pct}
            onChange={setPct}
            min={1}
            max={100}
            suffix="%"
          />
          <Field
            label="Draw label"
            value={seed}
            onChange={setSeed}
            max={60}
            hint="Keep it to repeat the same draw."
          />
        </div>
        {draw.data && (
          <Banner tone="ok" title="Sample drawn">
            {Object.entries(draw.data)
              .filter(([, v]) => typeof v !== "object")
              .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${String(v)}`)
              .join(" · ")}
          </Banner>
        )}
      </FormCard>
      <Panel title="How often a moderator agrees with an assessor">
        <PersonPicker
          labelText="Assessor"
          value={assessor}
          onChange={setAssessor}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER", "EXAMINATION_OFFICER", "EXTERNAL_EXAMINER"]}
        />
        {assessor && (
          <Loaded q={agree}>
            {(d) => {
              const r = num(d.rate ?? d.agreementRate);
              return (
                <Tally
                  items={[
                    {
                      k: "Agreement",
                      v:
                        d.rate === null
                          ? "Not enough checks"
                          : `${Math.round(r <= 1 ? r * 100 : r)}%`,
                      tone: r >= 0.8 || r >= 80 ? "ok" : "warn",
                    },
                    { k: "Checked", v: num(d.total ?? d.checked) },
                  ]}
                />
              );
            }}
          </Loaded>
        )}
      </Panel>
    </div>
  );
}

export function PracticalSessionsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(B.getPracticalSessions, [n]);
  const inc = useGet<unknown>(`${B.getPracticalIncidents}?status=open`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const [aid, setAid] = useState("");
  const [assessor, setAssessor] = useState("");
  const [venue, setVenue] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cap, setCap] = useState("10");
  const [cand, setCand] = useState<Record<string, StudentRow | null>>({});
  const [cancelWhy, setCancelWhy] = useState<Record<string, string>>({});
  const [action, setAction] = useState<Record<string, string>>({});
  const c = whole(cap);
  const problem = !aid
    ? "Choose the assessment."
    : !assessor
      ? "Choose the assessor."
      : venue.trim().length < 2
        ? "Enter the venue."
        : !start || !end
          ? "Set the start and end."
          : new Date(end) <= new Date(start)
            ? "It must end after it starts."
            : c === null || c < 1
              ? "Capacity must be at least 1."
              : "";
  const sessions = rowsOf(list.data, "items", "sessions");
  const incidents = rowsOf(inc.data, "items", "incidents");
  return (
    <div className="space-y-4">
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Practical sessions">
        <Loaded q={list}>
          {() =>
            sessions.length === 0 ? (
              <Empty>No practical sessions are scheduled.</Empty>
            ) : (
              <ul className="space-y-3">
                {sessions.map((s) => {
                  const id = str(s.id);
                  const open = str(s.status) === "scheduled";
                  const full = num(s.booked) >= num(s.capacity);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">{str(s.venue)}</span>
                        <StatusPill status={str(s.status)} />
                      </div>
                      <p className="text-xs text-ink/65">
                        {stamp(str(s.startsAt))} to {stamp(str(s.endsAt))} · {num(s.booked)} of{" "}
                        {num(s.capacity)} booked
                      </p>
                      {open && (
                        <div className="mt-2 space-y-2">
                          <StudentFinder
                            label="Book a candidate"
                            value={cand[id] ?? null}
                            onChange={(v) => setCand({ ...cand, [id]: v })}
                          />
                          <div className="flex flex-wrap items-end gap-2">
                            <Go
                              busy={act.busy}
                              disabled={!cand[id] || full}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    B.postPracticalSessionsBook(id),
                                    "POST",
                                    { studentId: cand[id]?.id },
                                    "Candidate booked.",
                                  )
                                )
                                  setCand({ ...cand, [id]: null });
                              }}
                            >
                              Book
                            </Go>
                            {full && (
                              <span className="text-xs text-ink/60">
                                Booking is off: the session is full.
                              </span>
                            )}
                            <div className="min-w-[14rem] flex-1">
                              <Field
                                label="Reason to cancel"
                                value={cancelWhy[id] ?? ""}
                                onChange={(v) => setCancelWhy({ ...cancelWhy, [id]: v })}
                                max={300}
                              />
                            </div>
                            <TwoStep
                              label="Cancel the session"
                              sure="Yes, cancel"
                              danger
                              disabled={(cancelWhy[id] ?? "").trim().length < 3}
                              onYes={() =>
                                void act.run(
                                  B.postPracticalSessionsCancel(id),
                                  "POST",
                                  { reason: (cancelWhy[id] ?? "").trim() },
                                  "Session cancelled.",
                                )
                              }
                            />
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Schedule a practical session"
        submit="Schedule it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              B.postPracticalSessions,
              "POST",
              {
                assessmentId: aid,
                assessorId: assessor,
                venue: venue.trim(),
                startsAt: localIso(start),
                endsAt: localIso(end),
                capacity: c,
              },
              "Session scheduled.",
            )
          )
            setVenue("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Scheduling is off because: {problem}</p>}
        <AssessmentChoice value={aid} onChange={setAid} />
        <PersonPicker
          labelText="Assessor"
          value={assessor}
          onChange={setAssessor}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER", "EXAMINATION_OFFICER", "EXTERNAL_EXAMINER"]}
        />
        <Field label="Venue" value={venue} onChange={setVenue} max={160} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Starts" type="datetime-local" value={start} onChange={setStart} />
          <Field label="Ends" type="datetime-local" value={end} onChange={setEnd} />
          <NumBox label="Places" value={cap} onChange={setCap} min={1} />
        </div>
      </FormCard>
      <Section title="Open incidents">
        <Loaded q={inc}>
          {() =>
            incidents.length === 0 ? (
              <Empty>No open practical incidents.</Empty>
            ) : (
              <ul className="space-y-2">
                {incidents.map((i) => {
                  const id = str(i.id);
                  const text = action[id] ?? "";
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">{str(i.kind).replace(/_/g, " ")}</span>
                        {bool(i.danger) && <StatusPill status="danger" />}
                      </div>
                      <p>{str(i.description)}</p>
                      <Field
                        label="What was done about it"
                        value={text}
                        onChange={(v) => setAction({ ...action, [id]: v })}
                        max={1000}
                      />
                      <TwoStep
                        label="Close the incident"
                        sure="Yes, close it"
                        disabled={text.trim().length < 10}
                        onYes={() =>
                          void act.run(
                            B.postPracticalIncidentsClose(id),
                            "POST",
                            { actionTaken: text.trim() },
                            "Incident closed.",
                          )
                        }
                      />
                      {text.trim().length < 10 && (
                        <p className="text-xs text-ink/60">
                          Closing is off until you describe the action taken (at least 10 letters).
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function RetentionPanel() {
  const progs = useProgrammes();
  const [pid, setPid] = useState("");
  const [months, setMonths] = useState("60");
  const act = useAction();
  const run = useResult<Rec>();
  const m = whole(months);
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Deleting evidence cannot be undone">
        Always run a dry run first. Evidence under a hold is never removed.
      </Banner>
      <Choose1
        label="Programme"
        value={pid}
        onChange={setPid}
        options={progs.options}
        none={progs.busy ? "Loading…" : "Choose a programme…"}
        wide
      />
      {pid && (
        <>
          <FormCard
            title="How long to keep evidence"
            submit="Save the period"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={m === null || m < 6}
            onSubmit={() =>
              act.run(B.putRetention(pid), "PUT", { retainMonths: m }, "Retention period saved.")
            }
          >
            <NumBox
              label="Keep for"
              value={months}
              onChange={setMonths}
              min={6}
              suffix="months"
              hint="Counted from when the learner finishes."
            />
            {(m === null || m < 6) && (
              <p className="text-xs text-ink/60">
                Saving is off: keep evidence for at least 6 months.
              </p>
            )}
          </FormCard>
          <Panel title="Apply the rule">
            <div className="flex flex-wrap gap-2">
              <Go
                busy={run.busy}
                onClick={() => void run.run(B.postRetentionRun(pid), "POST", { dryRun: true })}
              >
                Dry run (nothing is deleted)
              </Go>
              <TwoStep
                label="Delete expired evidence"
                sure="Yes, delete it"
                danger
                onYes={() => void run.run(B.postRetentionRun(pid), "POST", { dryRun: false })}
              />
            </div>
            {run.err && <Banner tone="danger">{run.err}</Banner>}
            {run.data && (
              <Banner tone="ok" title="Result">
                {Object.entries(run.data)
                  .filter(([, v]) => typeof v !== "object")
                  .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${String(v)}`)
                  .join(" · ")}
              </Banner>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

export function AuditExportsPanel({ canDecide }: { canDecide: boolean }) {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(B.getAuditExports, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const progs = useProgrammes();
  const [purpose, setPurpose] = useState("");
  const [pid, setPid] = useState("");
  const [identity, setIdentity] = useState(false);
  const rows = rowsOf(list.data, "items", "exports");
  return (
    <div className="space-y-4">
      <Banner>
        An audit export bundles evidence for a regulator or auditor. It needs a stated purpose and
        an approval, and names are left out unless you ask for them.
      </Banner>
      <FormCard
        title="Request an export"
        submit="Request it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={purpose.trim().length < 10}
        onSubmit={async () => {
          if (
            await act.run(
              B.postAuditExports,
              "POST",
              { purpose: purpose.trim(), programmeId: pid || null, includeIdentity: identity },
              "Export requested.",
            )
          )
            setPurpose("");
        }}
      >
        <Field
          label="What is it for?"
          value={purpose}
          onChange={setPurpose}
          area
          rows={3}
          max={500}
        />
        {purpose.trim().length < 10 && (
          <p className="text-xs text-ink/60">
            Requesting is off until the purpose has at least 10 letters.
          </p>
        )}
        <Select
          label="Limit to a programme (optional)"
          value={pid}
          onChange={setPid}
          none="All programmes"
          options={progs.options}
        />
        <Check
          label="Include learners’ names"
          checked={identity}
          onChange={setIdentity}
          hint="Leave off unless the auditor needs to know who the learners are."
        />
      </FormCard>
      <Section title="Requests">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No exports have been requested.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((x) => {
                  const id = str(x.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">{clip(str(x.purpose), 100)}</span>
                        <StatusPill status={str(x.status)} />
                      </div>
                      <p className="text-xs text-ink/60">
                        Requested {stamp(str(x.createdAt))}
                        {bool(x.includeIdentity) && " · includes names"}
                        {str(x.expiresAt) && ` · usable until ${stamp(str(x.expiresAt))}`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {canDecide && str(x.status) === "requested" && (
                          <>
                            <Go
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  B.postAuditExportsDecide(id),
                                  "POST",
                                  { approve: true },
                                  "Approved.",
                                )
                              }
                            >
                              Approve
                            </Go>
                            <TwoStep
                              label="Refuse"
                              sure="Yes, refuse"
                              danger
                              onYes={() =>
                                void act.run(
                                  B.postAuditExportsDecide(id),
                                  "POST",
                                  { approve: false },
                                  "Refused.",
                                )
                              }
                            />
                          </>
                        )}
                        {str(x.status) === "approved" && !str(x.deliveredAt) && (
                          <Go
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                B.postAuditExportsDeliver(id),
                                "POST",
                                {},
                                "Export built; it is now marked delivered.",
                              )
                            }
                          >
                            Build and deliver
                          </Go>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
