// A64 ENR — who may open a course and why: holds, the access policy and its decision log, late enrolment, exceptions, auditor access, and the learner's own explanation.
// Real routes (under /enrolment-ops): GET /hold-reasons, GET /holds, POST /holds/:enrollmentId, POST /holds/:id/lift, GET /my-access/:courseId, GET|PUT /policy, GET /access-log,
// GET|POST /late, POST /late/mine, POST /late/:id/decide, GET|POST /exceptions, POST /exceptions/:id/resolve, GET|POST /audit-access, DELETE /audit-access/:id.
import { useEffect, useState } from "react";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, Toggle, asArr, bool, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, whole } from "../ui62";
import { E } from "./enrRoutes";
import {
  EnrolmentPicker,
  StudentFinder,
  rowsOf,
  type EnrolRow,
  type StudentRow,
} from "./enrShared";

const FALLBACK_REASONS = [
  { id: "fees", label: "Unpaid fees" },
  { id: "conduct", label: "Conduct case" },
  { id: "integrity", label: "Academic integrity" },
  { id: "documents", label: "Missing documents" },
  { id: "attendance", label: "Attendance" },
  { id: "other", label: "Other" },
];

function useUnits() {
  const q = useGet<unknown>("/registry/enrolment-options");
  const units = rowsOf(q.data).map((u) => ({
    id: str(u.id),
    label: `${str(u.code)} · ${str(u.title)}`,
    courses: asArr<Rec>(u.courses).map((c) => ({ id: str(c.id), label: str(c.title) })),
  }));
  return { units, busy: q.busy };
}

export function HoldsPanel() {
  const [status, setStatus] = useState<"active" | "lifted">("active");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${E.getHolds}?status=${status}`, [status, n]);
  const reasons = useGet<unknown>(E.getHoldReasons);
  const act = useAction(() => setN((x) => x + 1));
  const [enrol, setEnrol] = useState<EnrolRow | null>(null);
  const [code, setCode] = useState("fees");
  const [staff, setStaff] = useState("");
  const [msg, setMsg] = useState("");
  const [lift, setLift] = useState("");
  const [note, setNote] = useState("");
  const rs = rowsOf(reasons.data, "items", "reasons");
  const options = rs.length
    ? rs.map((r) => ({ id: str(r.code ?? r.id), label: str(r.label) }))
    : FALLBACK_REASONS;
  const defaultMsg = rs.find((r) => str(r.code ?? r.id) === code);
  const problem = !enrol
    ? "Choose the enrolment."
    : code === "other" && !staff.trim()
      ? "Say what the reason is when you choose Other."
      : staff.length > 500 || msg.length > 500
        ? "Notes are at most 500 letters."
        : "";
  const rows = rowsOf(list.data, "items", "holds");
  return (
    <div className="space-y-4">
      <Banner>
        A hold pauses a learner’s access to one course, for example while fees are unpaid. The
        learner is told why in plain words, and access returns when the hold is lifted.
      </Banner>
      <FormCard
        title="Pause someone’s access"
        submit="Place the hold"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        danger
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            E.postHolds(enrol?.id ?? ""),
            "POST",
            {
              reasonCode: code,
              staffNote: staff.trim() || null,
              studentMessage: msg.trim() || null,
            },
            "Access paused.",
          );
          if (ok) {
            setEnrol(null);
            setStaff("");
            setMsg("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Placing is off because: {problem}</p>}
        <EnrolmentPicker value={enrol} onChange={(e) => setEnrol(e)} />
        <Select label="Reason" value={code} onChange={setCode} options={options} />
        <Field
          label="Note for staff only"
          value={staff}
          onChange={setStaff}
          area
          rows={2}
          max={500}
        />
        <Field
          label="Message the learner will see (optional)"
          value={msg}
          onChange={setMsg}
          area
          rows={2}
          max={500}
          hint={
            str(defaultMsg?.student)
              ? `If left empty: “${str(defaultMsg?.student)}”`
              : "If left empty, a standard message for the reason is shown."
          }
        />
      </FormCard>
      <Segmented<"active" | "lifted">
        name="hold-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "active", label: "In force" },
          { id: "lifted", label: "Lifted" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>
              No {status === "active" ? "holds are in force" : "holds have been lifted"}.
            </Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((h) => (
                <li key={str(h.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(h.studentName)}{" "}
                      <span className="text-xs text-ink/60">
                        {str(h.studentNumber)} · {str(h.unitCode)}
                      </span>
                    </span>
                    <StatusPill status={str(h.status)} />
                  </div>
                  <p className="text-xs text-ink/60">
                    {options.find((o) => o.id === str(h.reasonCode))?.label ?? str(h.reasonCode)}
                  </p>
                  <p className="mt-1 text-xs">The learner sees: {str(h.studentMessage)}</p>
                  {str(h.status) === "active" && (
                    <div className="mt-2">
                      {lift === str(h.id) ? (
                        <div className="space-y-2 border-t border-line pt-2">
                          <Field
                            label="Why is access being restored?"
                            value={note}
                            onChange={setNote}
                            max={500}
                          />
                          <div className="flex gap-2">
                            <Go
                              busy={act.busy}
                              disabled={note.trim().length < 3}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    E.postHoldsLift(str(h.id)),
                                    "POST",
                                    { note: note.trim() },
                                    "Access restored.",
                                  )
                                ) {
                                  setLift("");
                                  setNote("");
                                }
                              }}
                            >
                              Restore access
                            </Go>
                            <Go quiet onClick={() => setLift("")}>
                              Cancel
                            </Go>
                          </div>
                        </div>
                      ) : (
                        <Go
                          quiet
                          onClick={() => {
                            setLift(str(h.id));
                            setNote("");
                          }}
                        >
                          Lift this hold
                        </Go>
                      )}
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

type Key =
  | "blockWithdrawn"
  | "allowCompletedReadOnly"
  | "allowFailedReadOnly"
  | "enforceWindows"
  | "enforceHolds";
const POLICY: { key: Key; label: string; hint: string }[] = [
  {
    key: "blockWithdrawn",
    label: "Close a course to learners who withdrew",
    hint: "They cannot open it again unless they are put back in progress.",
  },
  {
    key: "allowCompletedReadOnly",
    label: "Let learners re-read a course they completed",
    hint: "If off, finished courses are closed.",
  },
  {
    key: "allowFailedReadOnly",
    label: "Let learners re-read a course they failed",
    hint: "Useful while preparing for a retake.",
  },
  {
    key: "enforceWindows",
    label: "Respect access dates",
    hint: "Outside an enrolment’s dates, the course is closed.",
  },
  {
    key: "enforceHolds",
    label: "Respect holds",
    hint: "While a hold is in force, the course is paused.",
  },
];

export function AccessPolicyPanel({ canEdit }: { canEdit: boolean }) {
  const q = useGet<unknown>(E.getPolicy);
  const [draft, setDraft] = useState<Record<Key, boolean> | null>(null);
  const act = useAction(q.reload);
  const dir = useDirectory();
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [userId, setUserId] = useState("");
  const [hours, setHours] = useState("24");
  const h = whole(hours);
  const qs = new URLSearchParams();
  if (courseId) qs.set("courseId", courseId);
  if (userId) qs.set("userId", userId);
  if (h && h > 0 && h <= 720) qs.set("hours", String(h));
  const log = useGet<unknown>(`${E.getAccessLog}?${qs.toString()}`, [courseId, userId, hours]);
  const logRows = rowsOf(log.data, "items", "decisions");
  useEffect(() => {
    const p = rec(q.data);
    if (q.data !== null)
      setDraft(
        Object.fromEntries(POLICY.map((x) => [x.key, p[x.key] !== false])) as Record<Key, boolean>,
      );
  }, [q.data]);
  return (
    <div className="space-y-4">
      <Banner>
        The rules that decide whether a learner may open a course. They apply to everyone at once.
        Changing them is recorded in the audit log.
      </Banner>
      <Loaded q={q}>
        {() => (
          <Panel title="Access rules">
            {draft &&
              POLICY.map((p) => (
                <Toggle
                  key={p.key}
                  label={p.label}
                  hint={p.hint}
                  on={draft[p.key]}
                  disabled={!canEdit}
                  onChange={(v) => setDraft({ ...draft, [p.key]: v })}
                />
              ))}
            {canEdit ? (
              <Go
                busy={act.busy}
                onClick={() => void act.run(E.putPolicy, "PUT", draft, "Rules saved.")}
              >
                Save the rules
              </Go>
            ) : (
              <p className="text-xs text-ink/60">
                Only the registrar, principal or super admin can change these rules.
              </p>
            )}
            {act.err && <State tone="danger">{act.err}</State>}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
          </Panel>
        )}
      </Loaded>
      <Section
        title="Who was turned away"
        note="Every refused attempt to open a course is logged, once every five minutes for the same reason."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Choose1
            label="Course"
            value={courseId}
            onChange={setCourseId}
            options={courses.options}
            none="Any course"
            wide
          />
          <PersonPicker
            labelText="Learner"
            value={userId}
            onChange={setUserId}
            people={dir.people}
            ok={dir.ok}
            roles={["STUDENT"]}
          />
          <NumBox
            label="Look back"
            value={hours}
            onChange={setHours}
            min={1}
            max={720}
            suffix="hours"
          />
        </div>
        <Loaded q={log}>
          {() => (
            <AutoTable
              caption="Refused attempts"
              rows={logRows.map((r) => ({
                When: stamp(str(r.createdAt ?? r.at)),
                Learner: str(r.userName ?? r.userId).slice(0, 30),
                Course: str(r.courseTitle ?? r.courseId).slice(0, 30),
                Reason: str(r.reasonCode ?? r.reason).replace(/[:_]/g, " "),
              }))}
              empty="Nobody was turned away in this period."
              max={5}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function MyAccessPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? E.getMyAccess(courseId) : null, [courseId]);
  const a = rec(q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Cannot open a course? Choose it here and see the reason in plain words, and what to do next.
      </Banner>
      <Choose1
        label="Which course?"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {courseId && (
        <Loaded q={q}>
          {() => (
            <State tone={bool(a.allowed) ? "ok" : "warn"}>
              {bool(a.allowed)
                ? "You can open this course."
                : str(a.message) ||
                  "You cannot open this course right now. Please contact the registry."}
            </State>
          )}
        </Loaded>
      )}
    </div>
  );
}

type LateStatus = "pending" | "approved" | "refused";

export function LateEnrolmentPanel() {
  const [status, setStatus] = useState<LateStatus>("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${E.getLate}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const units = useUnits();
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [unitId, setUnitId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [semester, setSemester] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const unit = units.units.find((u) => u.id === unitId);
  const rows = rowsOf(list.data, "items", "requests");
  const problem = !student
    ? "Find the learner."
    : !unitId
      ? "Choose the unit."
      : semester.trim().length < 2
        ? "Type the semester, such as 2026-S1."
        : reason.trim().length < 5
          ? "Give the reason (at least 5 letters)."
          : reason.length > 1000
            ? "Keep the reason under 1000 letters."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        A learner who missed the enrolment period can be enrolled late with the registrar’s
        approval. Record the request, then approve or refuse it.
      </Banner>
      <FormCard
        title="Record a late-enrolment request"
        submit="Record the request"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            E.postLate,
            "POST",
            {
              studentId: student?.id,
              unitId,
              courseId: courseId || null,
              semester: semester.trim(),
              reason: reason.trim(),
            },
            "Request recorded.",
          );
          if (ok) {
            setReason("");
            setSemester("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <StudentFinder value={student} onChange={setStudent} />
        <Choose1
          label="Unit"
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setCourseId("");
          }}
          options={units.units}
          none={units.busy ? "Loading…" : "Choose a unit…"}
          wide
        />
        {unit && unit.courses.length > 0 && (
          <Choose1
            label="Course (optional)"
            value={courseId}
            onChange={setCourseId}
            options={unit.courses}
            none="Any course of this unit"
            wide
          />
        )}
        <Field label="Semester" value={semester} onChange={setSemester} placeholder="2026-S1" />
        <Field label="Reason" value={reason} onChange={setReason} area rows={3} max={1000} />
      </FormCard>
      <Segmented<LateStatus>
        name="late-enrol-status"
        value={status}
        onChange={setStatus}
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
                      <span className="text-xs text-ink/60">
                        {str(r.studentNumber)} · {str(r.unitCode)} · {str(r.semester)}
                      </span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="mt-1">{str(r.reason)}</p>
                  {str(r.decisionNote) && (
                    <p className="text-xs text-ink/70">Decision note: {str(r.decisionNote)}</p>
                  )}
                  {str(r.status) === "pending" &&
                    (open === str(r.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field label="Note (optional)" value={note} onChange={setNote} max={500} />
                        <div className="flex flex-wrap gap-2">
                          <Go
                            busy={act.busy}
                            onClick={async () => {
                              if (
                                await act.run(
                                  E.postLateDecide(str(r.id)),
                                  "POST",
                                  { approve: true, note: note.trim() || null },
                                  "Approved. The learner is enrolled.",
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
                            onClick={async () => {
                              if (
                                await act.run(
                                  E.postLateDecide(str(r.id)),
                                  "POST",
                                  { approve: false, note: note.trim() || null },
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
    </div>
  );
}

export function AskLateEnrolmentPanel() {
  const units = useUnits();
  const [unitId, setUnitId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [semester, setSemester] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction();
  const unit = units.units.find((u) => u.id === unitId);
  const problem = !unitId
    ? "Choose the unit."
    : semester.trim().length < 2
      ? "Type the semester."
      : reason.trim().length < 10
        ? "Explain why you are asking late (at least 10 letters)."
        : reason.length > 1000
          ? "Keep the reason under 1000 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Missed the enrolment period? Ask the registrar to enrol you late. Explain what happened. You
        will be told the decision.
      </Banner>
      <FormCard
        title="Ask to enrol late"
        submit="Send my request"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            E.postLateMine,
            "POST",
            {
              unitId,
              courseId: courseId || null,
              semester: semester.trim(),
              reason: reason.trim(),
            },
            "Request sent.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Choose1
          label="Unit"
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setCourseId("");
          }}
          options={units.units}
          none={units.busy ? "Loading…" : "Choose a unit…"}
          wide
        />
        {unit && unit.courses.length > 0 && (
          <Choose1
            label="Course (optional)"
            value={courseId}
            onChange={setCourseId}
            options={unit.courses}
            none="Any"
            wide
          />
        )}
        <Field label="Semester" value={semester} onChange={setSemester} placeholder="2026-S1" />
        <Field
          label="What happened?"
          value={reason}
          onChange={setReason}
          area
          rows={4}
          max={1000}
        />
      </FormCard>
    </div>
  );
}

const EXC_KINDS = [
  { id: "prerequisite_waiver", label: "Prerequisite waived" },
  { id: "capacity_override", label: "Class is full, enrol anyway" },
  { id: "programme_mismatch", label: "Unit is outside the learner’s programme" },
  { id: "duplicate_resolution", label: "Duplicate enrolment sorted out" },
  { id: "other", label: "Something else" },
];

export function ExceptionsPanel() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${E.getExceptions}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const units = useUnits();
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [unitId, setUnitId] = useState("");
  const [kind, setKind] = useState("prerequisite_waiver");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "exceptions");
  const problem = !student
    ? "Find the learner."
    : !unitId
      ? "Choose the unit."
      : reason.trim().length < 10
        ? "Explain the exception (at least 10 letters)."
        : reason.length > 1000
          ? "Keep it under 1000 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        An exception is a deliberate break from the normal rules, such as enrolling past capacity.
        Each one is recorded with its reason so it can be explained later.
      </Banner>
      <FormCard
        title="Record an exception"
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            E.postExceptions,
            "POST",
            { studentId: student?.id, unitId, kind, reason: reason.trim() },
            "Exception recorded.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <StudentFinder value={student} onChange={setStudent} />
        <Choose1
          label="Unit"
          value={unitId}
          onChange={setUnitId}
          options={units.units}
          none="Choose a unit…"
          wide
        />
        <Select label="What kind?" value={kind} onChange={setKind} options={EXC_KINDS} />
        <Field
          label="Why is it justified?"
          value={reason}
          onChange={setReason}
          area
          rows={3}
          max={1000}
        />
      </FormCard>
      <Segmented<"open" | "resolved">
        name="exc-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "Open" },
          { id: "resolved", label: "Resolved" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((x) => (
                <li key={str(x.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(x.studentName)}{" "}
                      <span className="text-xs text-ink/60">
                        {str(x.unitCode)} ·{" "}
                        {EXC_KINDS.find((k) => k.id === str(x.kind))?.label ?? str(x.kind)}
                      </span>
                    </span>
                    <StatusPill status={str(x.status)} />
                  </div>
                  <p className="mt-1">{str(x.reason)}</p>
                  {str(x.resolutionNote) && (
                    <p className="text-xs text-ink/70">Outcome: {str(x.resolutionNote)}</p>
                  )}
                  {str(x.status) === "open" &&
                    (open === str(x.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field
                          label="What was decided?"
                          value={note}
                          onChange={setNote}
                          area
                          rows={2}
                          max={1000}
                        />
                        <div className="flex gap-2">
                          <Go
                            busy={act.busy}
                            disabled={note.trim().length < 3}
                            onClick={async () => {
                              if (
                                await act.run(
                                  E.postExceptionsResolve(str(x.id)),
                                  "POST",
                                  { note: note.trim() },
                                  "Resolved.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Mark resolved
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
                          setOpen(str(x.id));
                          setNote("");
                        }}
                      >
                        Resolve
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function AuditAccessPanel({ canGrant }: { canGrant: boolean }) {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(E.getAuditAccess, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const courses = useCourseList();
  const [auditor, setAuditor] = useState("");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [courseId, setCourseId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [expires, setExpires] = useState("");
  const [useStudent, setUseStudent] = useState(false);
  const rows = rowsOf(list.data, "items", "grants");
  const exp = expires ? new Date(expires).getTime() : 0;
  const problem = !auditor
    ? "Choose the auditor."
    : !useStudent && !courseId
      ? "Choose a course, or tick “limit to one learner”."
      : useStudent && !student
        ? "Find the learner."
        : purpose.trim().length < 5
          ? "State the purpose (at least 5 letters)."
          : !exp
            ? "Choose when access ends."
            : exp <= Date.now()
              ? "Access must end in the future."
              : exp - Date.now() > 366 * 86_400_000
                ? "Access can last at most a year."
                : "";
  return (
    <div className="space-y-4">
      <Banner>
        Give an auditor temporary, read-only sight of one course or one learner’s enrolment records.
        It always has an end date and a stated purpose, and can be withdrawn at any time.
      </Banner>
      {canGrant && (
        <FormCard
          title="Grant audit access"
          submit="Grant access"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              E.postAuditAccess,
              "POST",
              {
                auditorUserId: auditor,
                studentId: useStudent ? student?.id : null,
                courseId: useStudent ? null : courseId,
                purpose: purpose.trim(),
                expiresAt: dateTimeLocalToIso(expires),
              },
              "Access granted.",
            );
            if (ok) {
              setPurpose("");
              setExpires("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Granting is off because: {problem}</p>}
          <PersonPicker
            labelText="Auditor"
            value={auditor}
            onChange={setAuditor}
            people={dir.people}
            ok={dir.ok}
            roles={["AUDITOR", "QA_OFFICER", "EXTERNAL_EXAMINER"]}
          />
          <Check
            label="Limit to one learner instead of a course"
            checked={useStudent}
            onChange={setUseStudent}
          />
          {useStudent ? (
            <StudentFinder value={student} onChange={setStudent} />
          ) : (
            <Choose1
              label="Course"
              value={courseId}
              onChange={setCourseId}
              options={courses.options}
              none="Choose a course…"
              wide
            />
          )}
          <Field label="Purpose" value={purpose} onChange={setPurpose} max={500} />
          <label className="block text-sm font-medium">
            Access ends
            <input
              type="datetime-local"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
        </FormCard>
      )}
      <Section title={`Access granted (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No audit access has been granted.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((g) => (
                  <li
                    key={str(g.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {str(g.auditorName ?? g.auditorUserId).slice(0, 40)}
                      </span>
                      <span className="block text-xs text-ink/60">
                        {str(g.purpose)} · until {stamp(str(g.expiresAt))}
                        {str(g.revokedAt) && " · withdrawn"}
                      </span>
                    </span>
                    {canGrant && !str(g.revokedAt) && (
                      <TwoStep
                        label="Withdraw"
                        sure="Yes, withdraw"
                        danger
                        onYes={() =>
                          void act.run(
                            E.deleteAuditAccess(str(g.id)),
                            "DELETE",
                            undefined,
                            "Access withdrawn.",
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Tally items={[{ k: "Grants", v: rows.length }]} />
    </div>
  );
}
