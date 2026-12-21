// A64 ATT — attendance records: the rules, history and who looked at it, excuses, corrections, and importing a register from a spreadsheet.
// Real routes (under /attendance-ops): GET|PUT /policy, GET /history, GET /view-log, GET|POST /excuses, GET|POST /excuses/mine, POST /excuses/:id/decide,
// GET|POST /corrections, GET|POST /corrections/mine, POST /corrections/:id/decide, POST /imports/preview, POST /imports/:id/commit.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, useResult, whole } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { T } from "./attRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const STATUSES = [
  { id: "present", label: "Present" },
  { id: "late", label: "Late" },
  { id: "absent", label: "Absent" },
  { id: "excused", label: "Excused" },
];
const today = () => new Date().toISOString().slice(0, 10);

export function CoursePick({
  value,
  onChange,
  label = "Course",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const c = useCourseList();
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={c.options}
      none={c.busy ? "Loading…" : "Choose a course…"}
      wide
    />
  );
}

type Pol = {
  lowPercent: string;
  criticalPercent: string;
  warnEnabled: boolean;
  warnCooldownDays: string;
  examMinPercent: string;
  certificateMinPercent: string;
  correctionWindowDays: string;
};

export function PolicyPanel({ canEdit }: { canEdit: boolean }) {
  const q = useGet<unknown>(T.getPolicy);
  const act = useAction(q.reload);
  const [p, setP] = useState<Pol | null>(null);
  useEffect(() => {
    const d = rec(q.data);
    if (q.data !== null)
      setP({
        lowPercent: String(num(d.lowPercent, 75)),
        criticalPercent: String(num(d.criticalPercent, 60)),
        warnEnabled: d.warnEnabled !== false,
        warnCooldownDays: String(num(d.warnCooldownDays, 14)),
        examMinPercent: String(num(d.examMinPercent)),
        certificateMinPercent: String(num(d.certificateMinPercent)),
        correctionWindowDays: String(num(d.correctionWindowDays, 14)),
      });
  }, [q.data]);
  const w = (k: keyof Pol) => (p ? whole(String(p[k])) : null);
  const problem = !p
    ? ""
    : w("lowPercent") === null || w("criticalPercent") === null
      ? "The two attendance levels are whole numbers."
      : (w("criticalPercent") as number) >= (w("lowPercent") as number)
        ? "The critical level must be lower than the low level."
        : [
              w("lowPercent"),
              w("criticalPercent"),
              w("examMinPercent"),
              w("certificateMinPercent"),
            ].some((x) => x === null || x < 0 || x > 100)
          ? "Percentages are from 0 to 100."
          : [w("warnCooldownDays"), w("correctionWindowDays")].some(
                (x) => x === null || x < 1 || x > 90,
              )
            ? "Days are from 1 to 90."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        The attendance rules for the whole institution: when a learner is flagged, how often
        warnings are sent, and how long a trainer has to fix a mistake.
      </Banner>
      <Loaded q={q}>
        {() =>
          p && (
            <FormCard
              title="Attendance rules"
              submit="Save the rules"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!canEdit || !!problem}
              onSubmit={() =>
                act.run(
                  T.putPolicy,
                  "PUT",
                  {
                    lowPercent: w("lowPercent"),
                    criticalPercent: w("criticalPercent"),
                    warnEnabled: p.warnEnabled,
                    warnCooldownDays: w("warnCooldownDays"),
                    examMinPercent: w("examMinPercent"),
                    certificateMinPercent: w("certificateMinPercent"),
                    correctionWindowDays: w("correctionWindowDays"),
                  },
                  "Rules saved.",
                )
              }
            >
              {!canEdit && (
                <p className="text-xs text-ink/60">
                  Only the registrar, principal or super admin can change these rules.
                </p>
              )}
              {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
              <NumBox
                label="Attendance is “low” below"
                value={p.lowPercent}
                onChange={(v) => setP({ ...p, lowPercent: v })}
                min={0}
                max={100}
                suffix="%"
              />
              <NumBox
                label="Attendance is “critical” below"
                value={p.criticalPercent}
                onChange={(v) => setP({ ...p, criticalPercent: v })}
                min={0}
                max={100}
                suffix="%"
              />
              <Check
                label="Send warnings to learners with low attendance"
                checked={p.warnEnabled}
                onChange={(v) => setP({ ...p, warnEnabled: v })}
              />
              <NumBox
                label="Wait between warnings"
                value={p.warnCooldownDays}
                onChange={(v) => setP({ ...p, warnCooldownDays: v })}
                min={1}
                max={90}
                suffix="days"
              />
              <NumBox
                label="Attendance needed to sit an exam"
                value={p.examMinPercent}
                onChange={(v) => setP({ ...p, examMinPercent: v })}
                min={0}
                max={100}
                suffix="%"
                hint="0 means no minimum."
              />
              <NumBox
                label="Attendance needed for a certificate"
                value={p.certificateMinPercent}
                onChange={(v) => setP({ ...p, certificateMinPercent: v })}
                min={0}
                max={100}
                suffix="%"
                hint="0 means no minimum."
              />
              <NumBox
                label="Days allowed to correct a record"
                value={p.correctionWindowDays}
                onChange={(v) => setP({ ...p, correctionWindowDays: v })}
                min={1}
                max={90}
                suffix="days"
              />
            </FormCard>
          )
        }
      </Loaded>
    </div>
  );
}

type By = "course" | "student";

export function HistoryPanel({ canSeeLog }: { canSeeLog: boolean }) {
  const [by, setBy] = useState<By>("course");
  const [courseId, setCourseId] = useState("");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [days, setDays] = useState("30");
  const hq =
    by === "course"
      ? courseId
        ? `courseId=${courseId}`
        : ""
      : student
        ? `studentId=${student.id}`
        : "";
  const hist = useGet<unknown>(hq ? `${T.getHistory}?${hq}` : null, [hq]);
  const d = whole(days);
  const log = useGet<unknown>(
    canSeeLog
      ? `${T.getViewLog}?${courseId ? `courseId=${courseId}&` : ""}days=${d && d > 0 && d <= 365 ? d : 30}`
      : null,
    [courseId, days, canSeeLog],
  );
  const rows = rowsOf(hist.data, "items", "history", "records");
  const logRows = rowsOf(log.data, "items", "views");
  return (
    <div className="space-y-4">
      <Banner>
        The full record of who was present, late, absent or excused, for a course or for one
        learner. Looking at attendance is itself recorded, so the record is only seen by people who
        need it.
      </Banner>
      <Segmented<By>
        name="att-by"
        value={by}
        onChange={setBy}
        options={[
          { id: "course", label: "A course" },
          { id: "student", label: "One learner" },
        ]}
      />
      {by === "course" ? (
        <CoursePick value={courseId} onChange={setCourseId} />
      ) : (
        <StudentFinder value={student} onChange={setStudent} />
      )}
      {hq && (
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Attendance history"
              rows={rows.map((r) => ({
                Date: str(r.sessionDate ?? r.date).slice(0, 10),
                Learner: str(r.studentName ?? r.studentNumber),
                Course: str(r.courseTitle).slice(0, 30),
                Status: str(r.status),
                Note: str(r.note),
              }))}
              empty="No attendance has been recorded."
              max={5}
            />
          )}
        </Loaded>
      )}
      {canSeeLog && (
        <Section
          title="Who has looked at attendance"
          note="Every time a person opens attendance, it is written down."
        >
          <NumBox
            label="Look back"
            value={days}
            onChange={setDays}
            min={1}
            max={365}
            suffix="days"
          />
          <Loaded q={log}>
            {() => (
              <AutoTable
                caption="Views"
                rows={logRows.map((r) => ({
                  When: stamp(str(r.createdAt)),
                  Who: str(r.userName ?? r.userId).slice(0, 30),
                  "Looked at": str(r.what ?? r.action),
                  Course: str(r.courseTitle ?? r.courseId).slice(0, 24),
                }))}
                empty="Nobody looked in this period."
                max={4}
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

const REASONS = [
  { id: "medical", label: "Medical" },
  { id: "bereavement", label: "Bereavement" },
  { id: "official_duty", label: "Official duty" },
  { id: "religious", label: "Religious" },
  { id: "other", label: "Something else" },
];

function ExcuseForm({ mine, onSaved }: { mine: boolean; onSaved: () => void }) {
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [courseId, setCourseId] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [reason, setReason] = useState("medical");
  const [note, setNote] = useState("");
  const act = useAction(onSaved);
  const problem =
    (!mine && !student ? "Find the learner. " : "") +
    (!courseId ? "Choose the course. " : "") +
    (!from || !to ? "Give both dates. " : to < from ? "The end date is before the start. " : "") +
    (note.trim().length < 5
      ? "Add a note or evidence (at least 5 letters). "
      : note.length > 1000
        ? "Keep the note under 1000 letters. "
        : "");
  return (
    <FormCard
      title={mine ? "Ask for an absence to be excused" : "Record an excused absence"}
      submit={mine ? "Send my request" : "Record it"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem.trim()}
      onSubmit={async () => {
        const body = {
          ...(mine ? {} : { studentId: student?.id }),
          courseId,
          fromDate: from,
          toDate: to,
          reasonCode: reason,
          evidenceNote: note.trim(),
        };
        const ok = await act.run(
          mine ? T.postExcusesMine : T.postExcuses,
          "POST",
          body,
          mine ? "Request sent." : "Recorded.",
        );
        if (ok) setNote("");
      }}
    >
      {problem.trim() && (
        <p className="text-xs text-ink/60">This is off because: {problem.trim()}</p>
      )}
      {!mine && <StudentFinder value={student} onChange={setStudent} />}
      <CoursePick value={courseId} onChange={setCourseId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
        <label className="block text-sm font-medium">
          To
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
      </div>
      <Select label="Reason" value={reason} onChange={setReason} options={REASONS} />
      <Field
        label="Note and evidence"
        value={note}
        onChange={setNote}
        area
        rows={3}
        max={1000}
        hint="For example: “Clinic letter dated 4 March”."
      />
    </FormCard>
  );
}

export function ExcusesPanel() {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [courseId, setCourseId] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(
    `${T.getExcuses}?status=${status}${courseId ? `&courseId=${courseId}` : ""}`,
    [status, courseId, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "excuses");
  return (
    <div className="space-y-4">
      <Banner>
        An approved excuse turns every missed session in its dates into “excused”, so it no longer
        counts against the learner’s attendance.
      </Banner>
      <ExcuseForm mine={false} onSaved={() => setN((x) => x + 1)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Segmented
          name="exc-s"
          value={status}
          onChange={(v) => setStatus(v as typeof status)}
          options={[
            { id: "pending", label: "Waiting" },
            { id: "approved", label: "Approved" },
            { id: "refused", label: "Refused" },
          ]}
        />
        <CoursePick value={courseId} onChange={setCourseId} label="Only this course" />
      </div>
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No excuses here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">{str(r.courseTitle)}</span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="text-xs text-ink/60">
                    {str(r.fromDate).slice(0, 10)} to {str(r.toDate).slice(0, 10)} ·{" "}
                    {REASONS.find((x) => x.id === str(r.reasonCode))?.label ?? str(r.reasonCode)}
                  </p>
                  <p>{str(r.evidenceNote)}</p>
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
                                  T.postExcusesDecide(str(r.id)),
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
                                  T.postExcusesDecide(str(r.id)),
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
      {act.err && <State tone="danger">{act.err}</State>}
    </div>
  );
}

function CorrectionForm({ mine, onSaved }: { mine: boolean; onSaved: () => void }) {
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [courseId, setCourseId] = useState("");
  const [date, setDate] = useState(today());
  const [to, setTo] = useState("present");
  const [reason, setReason] = useState("");
  const act = useAction(onSaved);
  const problem =
    (!mine && !student ? "Find the learner. " : "") +
    (!courseId ? "Choose the course. " : "") +
    (!date ? "Give the date. " : date > today() ? "The date cannot be in the future. " : "") +
    (reason.trim().length < 5
      ? "Give the reason (at least 5 letters). "
      : reason.length > 1000
        ? "Keep it under 1000 letters. "
        : "");
  return (
    <FormCard
      title={mine ? "Ask for my attendance to be corrected" : "Correct an attendance record"}
      submit={mine ? "Send my request" : "Ask for the correction"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem.trim()}
      onSubmit={async () => {
        const ok = await act.run(
          mine ? T.postCorrectionsMine : T.postCorrections,
          "POST",
          {
            ...(mine ? {} : { studentId: student?.id }),
            courseId,
            sessionDate: date,
            toStatus: to,
            reason: reason.trim(),
          },
          "Requested. A different person approves it.",
        );
        if (ok) setReason("");
      }}
    >
      {problem.trim() && (
        <p className="text-xs text-ink/60">This is off because: {problem.trim()}</p>
      )}
      {!mine && <StudentFinder value={student} onChange={setStudent} />}
      <CoursePick value={courseId} onChange={setCourseId} />
      <label className="block text-sm font-medium">
        Date of the session
        <input
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
        />
      </label>
      <Select label="It should say" value={to} onChange={setTo} options={STATUSES} />
      <Field label="What was wrong?" value={reason} onChange={setReason} area rows={3} max={1000} />
    </FormCard>
  );
}

export function CorrectionsPanel() {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${T.getCorrections}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "corrections");
  return (
    <div className="space-y-4">
      <Banner>
        A mistake in a register can be corrected within the allowed number of days. The person who
        asks cannot be the person who approves, and the old value is kept in the history.
      </Banner>
      <CorrectionForm mine={false} onSaved={() => setN((x) => x + 1)} />
      <Segmented
        name="cor-s"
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
            <Empty>No corrections here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">{str(r.sessionDate).slice(0, 10)}</span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p>
                    {str(r.fromStatus) || "no record"} → <strong>{str(r.toStatus)}</strong>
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
                                  T.postCorrectionsDecide(str(r.id)),
                                  "POST",
                                  { approve: true, note: note.trim() || null },
                                  "Approved. The record is corrected.",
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
                                  T.postCorrectionsDecide(str(r.id)),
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
      {act.err && <State tone="danger">{act.err}</State>}
    </div>
  );
}

export function RegisterImportPanel() {
  const [courseId, setCourseId] = useState("");
  const [date, setDate] = useState(today());
  const [csv, setCsv] = useState("");
  const [name, setName] = useState("");
  const [partial, setPartial] = useState(false);
  const prev = useResult<Rec>();
  const commit = useResult<Rec>();
  const p = rec(prev.data);
  const ok = asArr<Rec>(p.ok ?? p.rows);
  const errors = asArr<Rec>(p.errors);
  const id = str(p.id ?? p.importId);
  async function pick(f: File | undefined) {
    if (!f) return;
    prev.clear();
    commit.clear();
    setName(f.name);
    setCsv(f.size > 200_000 ? "" : await f.text());
  }
  return (
    <div className="space-y-4">
      <Banner>
        Bring in a register from a spreadsheet saved as CSV. The first row needs “student number”
        and “status” columns; each status is present, late, absent or excused. One file is for one
        session.
      </Banner>
      <CoursePick value={courseId} onChange={setCourseId} />
      <label className="block text-sm font-medium">
        Date of the session
        <input
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
        />
      </label>
      <label className="block text-sm font-medium">
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          className="mt-1 block min-h-[44px] w-full text-sm"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </label>
      {name && (
        <p className="text-xs text-ink/70">
          {name}
          {csv ? "" : " — too large (limit 200,000 letters)"}
        </p>
      )}
      <Go
        busy={prev.busy}
        disabled={!courseId || !date || csv.length < 10}
        onClick={() =>
          void prev.run(T.postImportsPreview, "POST", { courseId, sessionDate: date, csv })
        }
      >
        Check the file
      </Go>
      {(!courseId || csv.length < 10) && (
        <p className="text-xs text-ink/60">Choose a course and a file first.</p>
      )}
      {prev.err && <State tone="danger">{prev.err}</State>}
      {prev.data && (
        <Panel title="What will happen">
          <Tally
            items={[
              { k: "Ready", v: ok.length, tone: "ok" },
              { k: "Problems", v: errors.length, tone: errors.length ? "danger" : "ok" },
            ]}
          />
          {errors.length > 0 && (
            <AutoTable
              caption="Rows with problems"
              rows={errors.map((e) => ({
                Line: num(e.line),
                Student: str(e.studentNumber),
                Problem: str(e.message),
              }))}
              max={4}
            />
          )}
          {errors.length > 0 && (
            <Check
              label="Save the good rows and skip the problem rows"
              checked={partial}
              onChange={setPartial}
            />
          )}
          <Go
            busy={commit.busy}
            disabled={!id || ok.length === 0 || (errors.length > 0 && !partial)}
            onClick={async () => {
              if (await confirmAction(`Save ${ok.length} attendance record(s)?`))
                await commit.run(T.postImportsCommit(id), "POST", { allowPartial: partial });
            }}
          >
            Save the register
          </Go>
          {commit.err && <State tone="danger">{commit.err}</State>}
          {commit.data && <State tone="ok">Saved.</State>}
        </Panel>
      )}
    </div>
  );
}

export function MyExcusesPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(T.getExcusesMine, [n]);
  const cor = useGet<unknown>(T.getCorrectionsMine, [n]);
  const ex = rowsOf(list.data, "items", "excuses");
  const co = rowsOf(cor.data, "items", "corrections");
  return (
    <div className="space-y-4">
      <Banner>
        Missed a class for a good reason, or think your attendance was recorded wrongly? Tell your
        trainer here, with proof if you have it.
      </Banner>
      <ExcuseForm mine onSaved={() => setN((x) => x + 1)} />
      <Section title="My excuse requests">
        <Loaded q={list}>
          {() => (
            <AutoTable
              caption="Excuses"
              rows={ex.map((r) => ({
                Course: str(r.courseTitle).slice(0, 30),
                From: str(r.fromDate).slice(0, 10),
                To: str(r.toDate).slice(0, 10),
                State: str(r.status),
                Note: str(r.decisionNote),
              }))}
              empty="You have not asked for an excuse."
            />
          )}
        </Loaded>
      </Section>
      <CorrectionForm mine onSaved={() => setN((x) => x + 1)} />
      <Section title="My correction requests">
        <Loaded q={cor}>
          {() => (
            <AutoTable
              caption="Corrections"
              rows={co.map((r) => ({
                Course: str(r.courseTitle).slice(0, 30),
                Date: str(r.sessionDate).slice(0, 10),
                "Should say": str(r.toStatus),
                State: str(r.status),
              }))}
              empty="You have not asked for a correction."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}
