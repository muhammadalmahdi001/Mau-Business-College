// A65 COM — Messages and alerts: send one person an email, text or push message and follow its delivery; alert a course when feedback, grades or lessons change; remind a sitting;
// read the communication audit log; lift blocked addresses.
// Real routes (under /registry-com): POST /users/:id/email, POST /users/:id/sms, POST /users/:id/push, GET /notifications/:id/status, POST /assessments/:id/remind,
// POST /assessments/:id/feedback-available, POST /submissions/:id/grade-alert, POST /lessons/:id/update-alert, GET /audit, GET /audit/export, GET /suppressions, POST /suppressions/lift.
// Reads GET /assignments/:id/submissions to pick a submission. Browser push subscription (POST /push/subscribe) is not offered here because it needs a service worker.
import { useState } from "react";
import { apiFetch } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, AssignmentPick, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useAssessmentOptions } from "../ui61";
import { LessonScope, Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { C } from "./comRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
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
  </>
);
const CATS = [
  "announcement",
  "academic",
  "exam",
  "feedback",
  "fees",
  "enrolment",
  "content",
  "live_class",
  "security",
  "system",
].map((c) => ({ id: c, label: nice(c) }));

export function DirectMessagePanel() {
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const [channel, setChannel] = useState("email");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [cat, setCat] = useState("announcement");
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sentId, setSentId] = useState("");
  const [msg, setMsg] = useState("");
  const status = useGet<Rec>(sentId ? C.getNotificationsStatus(sentId) : null, [sentId]);
  const problem = !user
    ? "Choose who it is for."
    : title.trim().length < 2
      ? "Give it a title."
      : body.trim().length < 5
        ? "Write the message."
        : "";
  async function send() {
    setBusy(true);
    setErr("");
    setMsg("");
    setSentId("");
    const path =
      channel === "email"
        ? C.postUsersEmail(user)
        : channel === "sms"
          ? C.postUsersSms(user)
          : C.postUsersPush(user);
    try {
      const r = await apiFetch<Rec>(path, {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          category: cat,
          priority: urgent ? "urgent" : "normal",
        }),
      });
      setMsg("Sent.");
      setSentId(str(r.notificationId ?? r.id));
      setBody("");
    } catch (e) {
      setErr((e as Error).message || "It could not be sent.");
    } finally {
      setBusy(false);
    }
  }
  const deliveries = rowsOf(status.data, "deliveries");
  return (
    <div className="space-y-4">
      <Banner>
        Learners can switch some kinds of message off. Urgent messages are sent even so.
      </Banner>
      <FormCard
        title="Message one person"
        submit="Send it"
        busy={busy}
        msg={msg}
        err={err}
        disabled={!!problem}
        onSubmit={() => void send()}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <PersonPicker
          labelText="To"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
        />
        <Segmented
          name="com-channel"
          value={channel}
          onChange={setChannel}
          options={[
            { id: "email", label: "Email" },
            { id: "sms", label: "Text message" },
            { id: "push", label: "Phone alert" },
          ]}
        />
        <Field label="Title" value={title} onChange={setTitle} max={200} />
        <Field
          label="Message"
          value={body}
          onChange={setBody}
          area
          rows={5}
          max={channel === "sms" ? 480 : 4000}
          hint={channel === "sms" ? "Text messages should be short." : undefined}
        />
        <Select label="About" value={cat} onChange={setCat} options={CATS} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />{" "}
          This is urgent
        </label>
      </FormCard>
      {sentId && (
        <Section title="Did it arrive?">
          <Loaded q={status}>
            {(s) => (
              <div className="space-y-1 text-sm">
                <p>
                  {str(s.sentAt) ? `Sent ${stamp(str(s.sentAt))}.` : "Waiting to be sent."}{" "}
                  {bool(s.read) ? `Read ${stamp(str(s.readAt))}.` : "Not read yet."}
                </p>
                {deliveries.map((d, i) => (
                  <p key={i} className="text-xs">
                    {nice(str(d.channel))}: <StatusPill status={str(d.status)} /> after{" "}
                    {num(d.attempts)} attempt(s)
                  </p>
                ))}
              </div>
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function CourseAlertsPanel() {
  const t = useTeachingCourses();
  const asm = useAssessmentOptions();
  const act = useAction();
  const [kind, setKind] = useState("remind");
  const [a, setA] = useState("");
  const [title, setTitle] = useState("");
  const [course, setCourse] = useState("");
  const [asg, setAsg] = useState("");
  const [subs, setSubs] = useState<Rec[]>([]);
  const [sub, setSub] = useState("");
  const [lesson, setLesson] = useState({ courseId: "", lessonId: "" });
  const [lk, setLk] = useState("published");
  async function loadSubs(id: string) {
    setAsg(id);
    setSub("");
    setSubs([]);
    if (!id) return;
    try {
      setSubs(
        rowsOf(
          await apiFetch<unknown>(`/assignments/${id}/submissions`),
          "rows",
          "submissions",
        ).filter((r) => str(r.submissionId) && str(r.status) === "GRADED"),
      );
    } catch {
      setSubs([]);
    }
  }
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="com-alert"
        value={kind}
        onChange={setKind}
        options={[
          { id: "remind", label: "Remind a sitting" },
          { id: "feedback", label: "Feedback is ready" },
          { id: "grade", label: "A mark is out" },
          { id: "lesson", label: "A lesson changed" },
        ]}
      />
      {(kind === "remind" || kind === "feedback") && (
        <Choose1
          label="Assessment"
          value={a}
          onChange={setA}
          options={asm.options}
          none="Choose…"
          wide
        />
      )}
      {kind === "remind" && (
        <>
          <p className="text-sm text-ink/75">Everyone sitting it gets a reminder now.</p>
          <TwoStep
            label="Send the reminder"
            sure="Yes, remind everyone"
            disabled={!a}
            onYes={() =>
              void act.run(C.postAssessmentsRemind(a), "POST", undefined, "Reminder sent.")
            }
          />
          {!a && (
            <p className="text-xs text-ink/60">Sending is off until an assessment is chosen.</p>
          )}
        </>
      )}
      {kind === "feedback" && (
        <>
          <Field
            label="What the message says it is about"
            value={title}
            onChange={setTitle}
            max={200}
          />
          <TwoStep
            label="Tell learners"
            sure="Yes, tell them"
            disabled={!a || title.trim().length < 3}
            onYes={() =>
              void act.run(
                C.postAssessmentsFeedbackAvailable(a),
                "POST",
                { title: title.trim() },
                "Learners told.",
              )
            }
          />
          {(!a || title.trim().length < 3) && (
            <p className="text-xs text-ink/60">
              Sending is off until an assessment and a title are given.
            </p>
          )}
        </>
      )}
      {kind === "grade" && (
        <>
          <AssignmentPick
            courses={t.courses}
            courseId={course}
            setCourseId={setCourse}
            assignmentId={asg}
            setAssignmentId={(v) => void loadSubs(v)}
          />
          {asg && (
            <Select
              label="Learner (marked work)"
              value={sub}
              onChange={setSub}
              options={subs.map((s) => ({ id: str(s.submissionId), label: str(s.fullName) }))}
              none={subs.length ? "Choose…" : "No marked work yet"}
            />
          )}
          <Go
            busy={act.busy}
            disabled={!sub}
            onClick={() =>
              void act.run(
                C.postSubmissionsGradeAlert(sub),
                "POST",
                undefined,
                "The learner was told their mark is out.",
              )
            }
          >
            Tell the learner
          </Go>
          {!sub && (
            <p className="text-xs text-ink/60">Sending is off until marked work is chosen.</p>
          )}
        </>
      )}
      {kind === "lesson" && (
        <LessonScope value={lesson} onChange={setLesson}>
          {(p) => (
            <div className="space-y-2">
              <Select
                label="What happened"
                value={lk}
                onChange={setLk}
                options={[
                  { id: "published", label: "New lesson published" },
                  { id: "changed", label: "Lesson was changed" },
                ]}
              />
              <TwoStep
                label="Alert the course"
                sure="Yes, alert everyone enrolled"
                disabled={!p.lessonId}
                onYes={() =>
                  void act.run(
                    C.postLessonsUpdateAlert(p.lessonId),
                    "POST",
                    { kind: lk },
                    "Course alerted.",
                  )
                }
              />
              {!p.lessonId && (
                <p className="text-xs text-ink/60">Sending is off until a lesson is chosen.</p>
              )}
            </div>
          )}
        </LessonScope>
      )}
    </div>
  );
}

export function CommAuditPanel() {
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = useGet<unknown>(
    `${C.getAudit}?limit=100${action.trim() ? `&action=${encodeURIComponent(action.trim().toUpperCase())}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}T23:59:59` : ""}`,
    [action, from, to],
  );
  const [dl, setDl] = useState("");
  const rows = rowsOf(q.data, "items", "events");
  const bad = from && to && from > to ? "The start is after the end." : "";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Kind of event (for example SENT)" value={action} onChange={setAction} />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </div>
      {bad && (
        <p role="alert" className="text-sm text-red-700">
          {bad}
        </p>
      )}
      {dl && (
        <p role="alert" className="text-sm text-red-700">
          {dl}
        </p>
      )}
      <Go
        quiet
        onClick={() => {
          setDl("");
          downloadFrom(
            `${C.getAuditExport}${action.trim() ? `?action=${encodeURIComponent(action.trim().toUpperCase())}` : ""}`,
            "communication-audit.csv",
          ).catch((e) => setDl((e as Error).message || "Download failed."));
        }}
      >
        Download as a spreadsheet
      </Go>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No events match.</Empty>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                  {stamp(str(r.when))} ·{" "}
                  {str(r.what)
                    .replace(/^COMM_/, "")
                    .replace(/_/g, " ")
                    .toLowerCase()}{" "}
                  · {str(r.entityType)}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function SuppressionsPanel() {
  const [all, setAll] = useState(false);
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${C.getSuppressions}${all ? "?all=1" : ""}`, [all, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items");
  return (
    <div className="space-y-4">
      <Banner>
        When an address keeps bouncing, messages to it are stopped. Lift the block once the address
        has been fixed.
      </Banner>
      <Status act={act} />
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Also show
        addresses already unblocked
      </label>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No address is blocked.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    {str(r.address)} · {str(r.channel)} · {nice(str(r.reason))} · since{" "}
                    {stamp(str(r.createdAt))}
                  </span>
                  {str(r.liftedAt) ? (
                    <StatusPill status="lifted" />
                  ) : (
                    <TwoStep
                      label="Lift the block"
                      sure="Yes, lift it"
                      onYes={() =>
                        void act.run(
                          C.postSuppressionsLift,
                          "POST",
                          { channel: str(r.channel), address: str(r.address) },
                          "Block lifted.",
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
    </div>
  );
}
