// A64 EXM — running an exam: the rules, incidents that need investigating, extra-time requests, and who may open the paper.
// Real routes (under /exam-ops): GET|PUT /policy, GET|POST /incidents, GET /incidents/:id/trail, POST /incidents/:id/entries, POST /incidents/:id/close, POST /incidents/:id/reopen,
// GET|POST /time-requests, POST /time-requests/:id/decide, GET|PUT /restriction/:assessmentId.
import { useEffect, useState } from "react";
import { dateTimeLocalToIso, isoToDateTimeLocal } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, Toggle, num, rec, str } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, whole } from "../ui62";
import { AssessmentChoice, SubmissionChoice, rowsOf } from "../grd64/grdShared";
import { X } from "./exmRoutes";

type Pol = {
  maxExtraMinutes: string;
  secondApproverForTime: boolean;
  bankGrantsRequired: boolean;
  exportRequiresApproval: boolean;
  maxCopies: string;
  accessLogRetentionMonths: string;
  incidentRetentionMonths: string;
};

export function ExamRulesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useGet<unknown>(X.getPolicy);
  const act = useAction(q.reload);
  const [p, setP] = useState<Pol | null>(null);
  useEffect(() => {
    const d = rec(q.data);
    if (q.data !== null)
      setP({
        maxExtraMinutes: String(num(d.maxExtraMinutes, 120)),
        secondApproverForTime: d.secondApproverForTime !== false,
        bankGrantsRequired: !!d.bankGrantsRequired,
        exportRequiresApproval: d.exportRequiresApproval !== false,
        maxCopies: String(num(d.maxCopies, 3)),
        accessLogRetentionMonths: String(num(d.accessLogRetentionMonths, 24)),
        incidentRetentionMonths: String(num(d.incidentRetentionMonths, 60)),
      });
  }, [q.data]);
  const w = (k: keyof Pol) => (p ? whole(String(p[k])) : null);
  const inRange = (k: keyof Pol, lo: number, hi: number) => {
    const v = w(k);
    return v !== null && v >= lo && v <= hi;
  };
  const problem = !p
    ? ""
    : !inRange("maxExtraMinutes", 0, 600)
      ? "Extra time is 0 to 600 minutes."
      : !inRange("maxCopies", 1, 50)
        ? "Copies are 1 to 50."
        : !inRange("accessLogRetentionMonths", 6, 120)
          ? "Keep the access log for 6 to 120 months."
          : !inRange("incidentRetentionMonths", 12, 240)
            ? "Keep incidents for 12 to 240 months."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        The rules for how exams are run: how much extra time can be given and by whom, who may print
        or export papers, and how long records are kept.
      </Banner>
      <Loaded q={q}>
        {() =>
          p && (
            <FormCard
              title="Exam rules"
              submit="Save the rules"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!canEdit || !!problem}
              onSubmit={() =>
                act.run(
                  X.putPolicy,
                  "PUT",
                  {
                    maxExtraMinutes: w("maxExtraMinutes"),
                    secondApproverForTime: p.secondApproverForTime,
                    bankGrantsRequired: p.bankGrantsRequired,
                    exportRequiresApproval: p.exportRequiresApproval,
                    maxCopies: w("maxCopies"),
                    accessLogRetentionMonths: w("accessLogRetentionMonths"),
                    incidentRetentionMonths: w("incidentRetentionMonths"),
                  },
                  "Rules saved.",
                )
              }
            >
              {!canEdit && (
                <p className="text-xs text-ink/60">
                  Only the examination office, principal or super admin can change these rules.
                </p>
              )}
              {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
              <NumBox
                label="Most extra time that can be given"
                value={p.maxExtraMinutes}
                onChange={(v) => setP({ ...p, maxExtraMinutes: v })}
                min={0}
                max={600}
                suffix="minutes"
              />
              <Toggle
                label="A second person must approve extra time"
                on={p.secondApproverForTime}
                onChange={(v) => setP({ ...p, secondApproverForTime: v })}
                disabled={!canEdit}
              />
              <Toggle
                label="People need a grant to open the question bank"
                on={p.bankGrantsRequired}
                onChange={(v) => setP({ ...p, bankGrantsRequired: v })}
                disabled={!canEdit}
                hint="If off, any trainer of the unit can."
              />
              <Toggle
                label="Printing or exporting a paper needs approval"
                on={p.exportRequiresApproval}
                onChange={(v) => setP({ ...p, exportRequiresApproval: v })}
                disabled={!canEdit}
              />
              <NumBox
                label="Most copies in one request"
                value={p.maxCopies}
                onChange={(v) => setP({ ...p, maxCopies: v })}
                min={1}
                max={50}
              />
              <NumBox
                label="Keep the access log for"
                value={p.accessLogRetentionMonths}
                onChange={(v) => setP({ ...p, accessLogRetentionMonths: v })}
                min={6}
                max={120}
                suffix="months"
              />
              <NumBox
                label="Keep incident records for"
                value={p.incidentRetentionMonths}
                onChange={(v) => setP({ ...p, incidentRetentionMonths: v })}
                min={12}
                max={240}
                suffix="months"
              />
            </FormCard>
          )
        }
      </Loaded>
    </div>
  );
}

const CATS = [
  { id: "malpractice", label: "Cheating or malpractice" },
  { id: "impersonation", label: "Someone sat for another person" },
  { id: "technical_failure", label: "Technical failure" },
  { id: "disruption", label: "Disruption in the room" },
  { id: "illness", label: "A candidate fell ill" },
  { id: "paper_error", label: "Error in the paper" },
  { id: "other", label: "Something else" },
];
const SEV = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "critical", label: "Critical" },
];
const ENTRY = [
  { id: "note", label: "Note" },
  { id: "evidence", label: "Evidence" },
  { id: "interview", label: "Interview" },
  { id: "finding", label: "Finding" },
  { id: "outcome", label: "Outcome" },
];

export function IncidentsPanel({ office }: { office: boolean }) {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${X.getIncidents}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [aid, setAid] = useState("");
  const [user, setUser] = useState("");
  const [cat, setCat] = useState("technical_failure");
  const [sev, setSev] = useState("medium");
  const [desc, setDesc] = useState("");
  const [place, setPlace] = useState("");
  const [when, setWhen] = useState("");
  const [witness, setWitness] = useState("");
  const [open, setOpen] = useState("");
  const problem = !aid
    ? "Choose the assessment."
    : desc.trim().length < 15
      ? "Describe what happened (at least a sentence)."
      : desc.length > 2000
        ? "Keep it under 2000 letters."
        : when && new Date(when).getTime() > Date.now() + 60_000
          ? "The time cannot be in the future."
          : "";
  const rows = rowsOf(list.data, "items", "incidents");
  return (
    <div className="space-y-4">
      <Banner>
        Write down anything that goes wrong in an exam as soon as it happens. Serious incidents, and
        anything about cheating, are passed to the examination office straight away.
      </Banner>
      <FormCard
        title="Report an incident"
        submit="Report it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            X.postIncidents,
            "POST",
            {
              assessmentId: aid,
              studentId: null,
              category: cat,
              severity: sev,
              description: desc.trim(),
              location: place.trim() || null,
              occurredAt: when ? dateTimeLocalToIso(when) : null,
              witnesses: witness.trim() || null,
            },
            "Incident reported.",
          );
          if (ok) {
            setDesc("");
            setPlace("");
            setWhen("");
            setWitness("");
            setUser("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Reporting is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setUser("");
          }}
        />
        {aid && (
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner involved (optional)"
          />
        )}
        <Select label="What kind of incident?" value={cat} onChange={setCat} options={CATS} />
        <Select label="How serious?" value={sev} onChange={setSev} options={SEV} />
        <Field label="What happened?" value={desc} onChange={setDesc} area rows={4} max={2000} />
        <Field label="Where (room or place)" value={place} onChange={setPlace} max={200} />
        <label className="block text-sm font-medium">
          When it happened
          <input
            type="datetime-local"
            value={when}
            max={isoToDateTimeLocal(new Date().toISOString())}
            onChange={(e) => setWhen(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
        <Field label="Witnesses (optional)" value={witness} onChange={setWitness} max={500} />
      </FormCard>
      <Segmented<"open" | "resolved">
        name="inc-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "Open" },
          { id: "resolved", label: "Closed" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No incidents here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {CATS.find((c) => c.id === str(r.category))?.label ?? str(r.category)}
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={str(r.severity)} />
                      <StatusPill status={str(r.status)} />
                    </span>
                  </div>
                  <p className="text-xs text-ink/60">
                    {str(r.assessmentTitle)} · {stamp(str(r.occurredAt ?? r.createdAt))}
                  </p>
                  <p className="mt-1">{str(r.description)}</p>
                  {office && (
                    <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                      {open === str(r.id) ? "Hide the file" : "Open the investigation"}
                    </Go>
                  )}
                  {office && open === str(r.id) && (
                    <Investigation
                      id={str(r.id)}
                      closed={str(r.status) === "resolved"}
                      onChanged={() => setN((x) => x + 1)}
                    />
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

function Investigation({
  id,
  closed,
  onChanged,
}: {
  id: string;
  closed: boolean;
  onChanged: () => void;
}) {
  const [k, setK] = useState(0);
  const trail = useGet<unknown>(X.getIncidentsTrail(id), [id, k]);
  const act = useAction(() => {
    setK((x) => x + 1);
    onChanged();
  });
  const [kind, setKind] = useState("note");
  const [body, setBody] = useState("");
  const [res, setRes] = useState("");
  const [why, setWhy] = useState("");
  const t = rowsOf(trail.data, "items", "entries", "trail");
  const hasFinding = t.some((e) => str(e.kind) === "finding");
  const hasOutcome = t.some((e) => str(e.kind) === "outcome");
  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3">
      <Loaded q={trail}>
        {() => (
          <AutoTable
            caption="Investigation record"
            rows={t.map((e) => ({
              When: stamp(str(e.createdAt)),
              Kind: ENTRY.find((x) => x.id === str(e.kind))?.label ?? str(e.kind),
              By: str(e.authorName ?? e.createdByName ?? e.createdById).slice(0, 24),
              Record: str(e.body),
            }))}
            empty="No records yet."
          />
        )}
      </Loaded>
      {!closed ? (
        <>
          <Select label="Add a record" value={kind} onChange={setKind} options={ENTRY} />
          <Field label="Record" value={body} onChange={setBody} area rows={3} max={4000} />
          <Go
            busy={act.busy}
            disabled={body.trim().length < 5}
            onClick={async () => {
              if (
                await act.run(
                  X.postIncidentsEntries(id),
                  "POST",
                  { kind, body: body.trim() },
                  "Record added.",
                )
              )
                setBody("");
            }}
          >
            Add the record
          </Go>
          <div className="space-y-2 rounded bg-sand p-3">
            <p className="text-sm font-medium">Close the incident</p>
            {(!hasFinding || !hasOutcome) && (
              <p className="text-xs text-ink/70">
                To close it, first add a finding{!hasFinding ? "" : " (done)"} and an outcome
                {!hasOutcome ? "" : " (done)"}.
              </p>
            )}
            <Field label="Resolution" value={res} onChange={setRes} area rows={2} max={2000} />
            <Go
              busy={act.busy}
              disabled={!res.trim() || !hasFinding || !hasOutcome}
              onClick={async () => {
                if (
                  await act.run(
                    X.postIncidentsClose(id),
                    "POST",
                    { resolution: res.trim() },
                    "Incident closed.",
                  )
                )
                  setRes("");
              }}
            >
              Close it
            </Go>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <Field label="Why reopen it?" value={why} onChange={setWhy} max={500} />
          <Go
            quiet
            busy={act.busy}
            disabled={why.trim().length < 5}
            onClick={async () => {
              if (
                await act.run(
                  X.postIncidentsReopen(id),
                  "POST",
                  { reason: why.trim() },
                  "Reopened.",
                )
              )
                setWhy("");
            }}
          >
            Reopen the incident
          </Go>
        </div>
      )}
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function ExtraTimePanel({ office }: { office: boolean }) {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(office ? `${X.getTimeRequests}?status=${status}` : null, [
    status,
    n,
    office,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const pol = useGet<unknown>(office ? X.getPolicy : null);
  const [aid, setAid] = useState("");
  const [user, setUser] = useState("");
  const [mins, setMins] = useState("15");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const max = num(rec(pol.data).maxExtraMinutes, 120);
  const m = whole(mins);
  const problem = !aid
    ? "Choose the assessment."
    : !user
      ? "Choose the learner."
      : m === null || m < 5 || m > max
        ? `Extra time is 5 to ${max} minutes.`
        : reason.trim().length < 10
          ? "Give the reason (at least 10 letters)."
          : reason.length > 1000
            ? "Keep it under 1000 letters."
            : "";
  const rows = rowsOf(list.data, "items", "requests");
  return (
    <div className="space-y-4">
      <Banner>
        Ask for more time for a learner, for example after a technical fault or because of an
        approved adjustment. The examination office decides, and the person who asks cannot be the
        one who approves.
      </Banner>
      <FormCard
        title="Ask for extra time"
        submit="Ask"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            X.postTimeRequests,
            "POST",
            { assessmentId: aid, studentUserId: user, minutes: m, reason: reason.trim() },
            "Requested.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setUser("");
          }}
        />
        {aid && (
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner"
          />
        )}
        <NumBox
          label="Extra minutes"
          value={mins}
          onChange={setMins}
          min={5}
          max={600}
          suffix="minutes"
        />
        <Field label="Reason" value={reason} onChange={setReason} area rows={3} max={1000} />
      </FormCard>
      {office && (
        <>
          <Segmented
            name="tr-status"
            value={status}
            onChange={(v) => setStatus(v as typeof status)}
            options={[
              { id: "pending", label: "Waiting" },
              { id: "approved", label: "Approved" },
              { id: "refused", label: "Refused" },
            ]}
          />
          <Loaded q={list}>
            {() =>
              rows.length === 0 ? (
                <Empty>No requests here.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {str(r.studentName)}{" "}
                          <span className="text-xs text-ink/60">{str(r.assessmentTitle)}</span>
                        </span>
                        <StatusPill status={str(r.status)} />
                      </div>
                      <p>
                        {num(r.minutes)} extra minutes · asked by{" "}
                        {str(r.requestedByName ?? r.requestedById).slice(0, 24)}
                      </p>
                      <p className="text-ink/80">{str(r.reason)}</p>
                      {str(r.status) === "pending" &&
                        (open === str(r.id) ? (
                          <div className="mt-2 space-y-2 border-t border-line pt-2">
                            <Field
                              label="Note (required if refusing)"
                              value={note}
                              onChange={setNote}
                              max={500}
                            />
                            <div className="flex flex-wrap gap-2">
                              <Go
                                busy={act.busy}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      X.postTimeRequestsDecide(str(r.id)),
                                      "POST",
                                      { approve: true, note: note.trim() || null },
                                      "Approved.",
                                    )
                                  )
                                    setOpen("");
                                }}
                              >
                                Approve
                              </Go>
                              <Go
                                quiet
                                danger
                                busy={act.busy}
                                disabled={!note.trim()}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      X.postTimeRequestsDecide(str(r.id)),
                                      "POST",
                                      { approve: false, note: note.trim() },
                                      "Refused.",
                                    )
                                  )
                                    setOpen("");
                                }}
                              >
                                Refuse
                              </Go>
                              <Go quiet onClick={() => setOpen("")}>
                                Cancel
                              </Go>
                            </div>
                          </div>
                        ) : (
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(str(r.id));
                              setNote("");
                            }}
                          >
                            Decide
                          </Go>
                        ))}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </>
      )}
    </div>
  );
}

const LEVELS = [
  { id: "staff_only", label: "Staff only" },
  { id: "invigilators", label: "Staff and invigilators" },
  { id: "open_to_candidates", label: "Open to candidates (at the release time)" },
];

export function PaperAccessPanel() {
  const [aid, setAid] = useState("");
  const q = useGet<unknown>(aid ? X.getRestriction(aid) : null, [aid]);
  const act = useAction(q.reload);
  const [level, setLevel] = useState("staff_only");
  const [release, setRelease] = useState("");
  const r = rec(q.data);
  useEffect(() => {
    if (q.data === null) {
      setLevel("staff_only");
      setRelease("");
      return;
    }
    setLevel(str(r.level, "staff_only"));
    setRelease(isoToDateTimeLocal(str(r.releaseAt) || null));
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const problem =
    level === "open_to_candidates" && !release ? "Choose when the paper opens to candidates." : "";
  return (
    <div className="space-y-4">
      <Banner>
        Decide who may open an exam paper before the exam. Until the release time, candidates cannot
        see it, however the paper was shared.
      </Banner>
      <AssessmentChoice value={aid} onChange={setAid} />
      {aid && (
        <Loaded q={q}>
          {() => (
            <FormCard
              title="Who may open the paper"
              submit="Save"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!!problem}
              onSubmit={() =>
                act.run(
                  X.putRestriction(aid),
                  "PUT",
                  {
                    level,
                    releaseAt:
                      level === "open_to_candidates" && release
                        ? dateTimeLocalToIso(release)
                        : null,
                  },
                  "Saved.",
                )
              }
            >
              {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
              <Select label="Who can open it" value={level} onChange={setLevel} options={LEVELS} />
              {level === "open_to_candidates" && (
                <label className="block text-sm font-medium">
                  Opens to candidates at
                  <input
                    type="datetime-local"
                    value={release}
                    onChange={(e) => setRelease(e.target.value)}
                    className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                  />
                </label>
              )}
              <Tally
                items={[
                  {
                    k: "Now",
                    v: LEVELS.find((l) => l.id === str(r.level))?.label ?? "No restriction set",
                  },
                ]}
              />
            </FormCard>
          )}
        </Loaded>
      )}
    </div>
  );
}
