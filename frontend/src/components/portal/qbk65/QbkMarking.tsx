// A65 QBK — Marking and results: double marking, correcting a score (direct and by request), external examiner comments, and a learner sitting an exam.
// Real routes (under /exams): GET|POST /submissions/:id/marks, PATCH /submissions/:id/amend, POST /amendments, POST|PATCH /external-moderation(/:id/outcome),
// GET /available/mine, POST /sessions/start, PATCH /sessions/:assessmentId/end, POST /submissions, POST /submissions/mcq.   Also reads GET /external-moderation/:assessmentId, GET /assessments/:id/take.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard } from "../ui60";
import { NumBox, Section, real, useResult } from "../ui62";
import { AssessmentChoice, SubmissionChoice } from "../grd64/grdShared";
import { Q } from "./qbkRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function DoubleMarkPanel() {
  const [aid, setAid] = useState("");
  const [sid, setSid] = useState("");
  const [n, setN] = useState(0);
  const marks = useGet<unknown>(sid ? Q.getSubmissionsMarks(sid) : null, [sid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [marker, setMarker] = useState<"1" | "2">("1");
  const [score, setScore] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(marks.data, "marks", "items");
  const s = real(score);
  const first = rows.find((r) => num(r.markerNumber) === 1);
  const second = rows.find((r) => num(r.markerNumber) === 2);
  const gap = first && second ? Math.abs(num(first.score) - num(second.score)) : null;
  const problem = !sid
    ? "Choose the hand-in."
    : s === null || s < 0
      ? "Enter the mark (0 or more)."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        Two different markers each give a mark without seeing the other’s. When they differ by more
        than the allowed gap, the hand-in goes to moderation.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          setSid("");
        }}
      />
      {aid && <SubmissionChoice assessmentId={aid} value={sid} onChange={setSid} reloadKey={n} />}
      {sid && (
        <>
          <Section title="Marks so far">
            <Loaded q={marks}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No one has marked this hand-in yet.</Empty>
                ) : (
                  <>
                    <ul className="space-y-2">
                      {rows.map((r) => (
                        <li
                          key={str(r.id) || `${r.markerNumber}`}
                          className="rounded border border-line bg-white p-3 text-sm"
                        >
                          <div className="flex justify-between">
                            <span className="font-medium">Marker {num(r.markerNumber)}</span>
                            <span>{num(r.score)}</span>
                          </div>
                          {str(r.feedback) && (
                            <p className="mt-1 text-xs text-ink/70">{str(r.feedback)}</p>
                          )}
                          <p className="text-xs text-ink/55">{stamp(str(r.createdAt))}</p>
                        </li>
                      ))}
                    </ul>
                    {gap !== null && (
                      <Tally
                        items={[
                          {
                            k: "Gap between the two marks",
                            v: gap,
                            tone: gap > 10 ? "warn" : "ok",
                          },
                        ]}
                      />
                    )}
                  </>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Add a mark"
            submit="Save my mark"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  Q.postSubmissionsMarks(sid),
                  "POST",
                  { score: s, markerNumber: Number(marker), feedback: note.trim() || undefined },
                  "Mark saved.",
                )
              ) {
                setScore("");
                setNote("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
            <Segmented
              name="marker"
              value={marker}
              onChange={setMarker}
              options={[
                { id: "1", label: "I am the first marker" },
                { id: "2", label: "I am the second marker" },
              ]}
            />
            <NumBox label="Mark" value={score} onChange={setScore} min={0} step={0.5} />
            <Field
              label="Comment for the learner (optional)"
              value={note}
              onChange={setNote}
              area
              rows={3}
              max={5000}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function CorrectionPanel({ canApplyDirectly }: { canApplyDirectly: boolean }) {
  const [aid, setAid] = useState("");
  const [sid, setSid] = useState("");
  const [score, setScore] = useState("");
  const [why, setWhy] = useState("");
  const [mode, setMode] = useState<"request" | "direct">("request");
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const [cur, setCur] = useState<number | null>(null);
  const s = real(score);
  const direct = canApplyDirectly && mode === "direct";
  const problem = !sid
    ? "Choose the hand-in."
    : s === null || s < 0
      ? "Enter the corrected score."
      : cur !== null && s === cur
        ? "That is the same as the current score."
        : why.trim().length < 5
          ? "Say why (at least 5 letters)."
          : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="A score is never silently changed">
        A request goes to the examination office, and someone other than you decides. Office staff
        can also correct a score directly; both routes are logged with the reason.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          setSid("");
          setCur(null);
        }}
      />
      {aid && (
        <SubmissionChoice
          assessmentId={aid}
          value={sid}
          reloadKey={n}
          onChange={(id, row) => {
            setSid(id);
            setCur(row?.score ?? null);
          }}
        />
      )}
      {sid && (
        <FormCard
          title={direct ? "Correct the score now" : "Ask for a correction"}
          submit={direct ? "Apply the correction" : "Send the request"}
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          danger={direct}
          onSubmit={async () => {
            const ok = direct
              ? await act.run(
                  Q.patchSubmissionsAmend(sid),
                  "PATCH",
                  { newScore: s, reason: why.trim() },
                  "Score corrected and logged.",
                )
              : await act.run(
                  Q.postAmendments,
                  "POST",
                  { submissionId: sid, proposedScore: s, reason: why.trim() },
                  "Request sent for a decision.",
                );
            if (ok) {
              setScore("");
              setWhy("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
          {canApplyDirectly && (
            <Segmented
              name="amend-mode"
              value={mode}
              onChange={setMode}
              options={[
                { id: "request", label: "Ask for approval" },
                { id: "direct", label: "Correct directly" },
              ]}
            />
          )}
          <Tally items={[{ k: "Current score", v: cur === null ? "Not marked" : cur }]} />
          <NumBox label="Corrected score" value={score} onChange={setScore} min={0} step={0.5} />
          <Field label="Reason" value={why} onChange={setWhy} area rows={3} max={1000} />
        </FormCard>
      )}
    </div>
  );
}

export function ExternalExaminerPanel() {
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const reviews = useGet<unknown>(aid ? Q.getExternalModeration(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [comments, setComments] = useState("");
  const [outcome, setOutcome] = useState<"" | "approved" | "changes_requested">("");
  const [reply, setReply] = useState<Record<string, string>>({});
  const rows = rowsOf(reviews.data, "items", "reviews");
  return (
    <div className="space-y-4">
      <Banner>
        For external examiners: comment on an assessment, then record your outcome. Other staff can
        read what was said but cannot change it.
      </Banner>
      <AssessmentChoice value={aid} onChange={setAid} />
      {aid && (
        <>
          <Section title="Comments on this assessment">
            <Loaded q={reviews}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No external comments yet.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((r) => {
                      const id = str(r.id);
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="text-xs text-ink/60">{stamp(str(r.createdAt))}</span>
                            {str(r.outcome) ? (
                              <StatusPill status={str(r.outcome)} />
                            ) : (
                              <StatusPill status="awaiting outcome" />
                            )}
                          </div>
                          <p className="mt-1">{str(r.comments)}</p>
                          {!str(r.outcome) && (
                            <div className="mt-2 space-y-2">
                              <Field
                                label="Final note (optional)"
                                value={reply[id] ?? ""}
                                onChange={(v) => setReply({ ...reply, [id]: v })}
                                max={5000}
                              />
                              <div className="flex flex-wrap gap-2">
                                <Go
                                  busy={act.busy}
                                  onClick={() =>
                                    void act.run(
                                      Q.patchExternalModerationOutcome(id),
                                      "PATCH",
                                      {
                                        outcome: "approved",
                                        comments: (reply[id] ?? "").trim() || undefined,
                                      },
                                      "Recorded as approved.",
                                    )
                                  }
                                >
                                  Approve
                                </Go>
                                <Go
                                  quiet
                                  busy={act.busy}
                                  onClick={() =>
                                    void act.run(
                                      Q.patchExternalModerationOutcome(id),
                                      "PATCH",
                                      {
                                        outcome: "changes_requested",
                                        comments: (reply[id] ?? "").trim() || undefined,
                                      },
                                      "Recorded: changes requested.",
                                    )
                                  }
                                >
                                  Ask for changes
                                </Go>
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
            title="Add your comments"
            submit="Submit comments"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={comments.trim().length < 2}
            onSubmit={async () => {
              if (
                await act.run(
                  Q.postExternalModeration,
                  "POST",
                  { assessmentId: aid, comments: comments.trim(), ...(outcome ? { outcome } : {}) },
                  "Comments submitted.",
                )
              ) {
                setComments("");
                setOutcome("");
              }
            }}
          >
            <Field
              label="Your comments"
              value={comments}
              onChange={setComments}
              area
              rows={5}
              max={5000}
            />
            <Segmented
              name="ext-outcome"
              value={outcome}
              onChange={setOutcome}
              options={[
                { id: "", label: "Decide later" },
                { id: "approved", label: "Approve" },
                { id: "changes_requested", label: "Changes needed" },
              ]}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

type Avail = Rec;
export function SitExamPanel() {
  const list = useGet<unknown>(Q.getAvailableMine);
  const [live, setLive] = useState<{ id: string; title: string } | null>(null);
  const rows = rowsOf(list.data, "items");
  const start = useResult<Rec>();
  const take = useResult<Rec>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const act = useAction(() => list.reload());
  const [done, setDone] = useState("");

  async function begin(a: Avail) {
    const s = await start.run(Q.postSessionsStart, "POST", { assessmentId: str(a.id) });
    if (!s) return;
    setLive({ id: str(a.id), title: str(a.title) });
    setAnswers({});
    setDone("");
    if (bool(a.isQuiz) || str(a.type) !== "ASSIGNMENT")
      await take.run(Q.getAssessmentsTake(str(a.id)));
  }
  const questions = asArr<Rec>(take.data?.questions);
  const answered = Object.values(answers).filter((v) => v.trim()).length;

  if (live) {
    return (
      <div className="space-y-4">
        <Banner title={live.title} tone="ok">
          Your sitting has started. Answer, hand in, then end the sitting. Closing this page does
          not stop the clock.
        </Banner>
        {take.err && <Banner tone="danger">{take.err}</Banner>}
        {questions.length > 0 ? (
          <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
            {questions.map((q, i) => {
              const id = str(q.id);
              const opts = asArr<unknown>(q.options).map(String);
              return (
                <fieldset key={id} className="rounded border border-line bg-white p-3">
                  <legend className="px-1 text-sm font-medium">
                    {i + 1}. {str(q.prompt)}{" "}
                    <span className="text-xs text-ink/60">({num(q.marks, 1)})</span>
                  </legend>
                  {opts.length > 0 ? (
                    opts.map((o) => (
                      <label key={o} className="flex min-h-[44px] items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={id}
                          checked={answers[id] === o}
                          onChange={() => setAnswers({ ...answers, [id]: o })}
                        />{" "}
                        {o}
                      </label>
                    ))
                  ) : (
                    <Field
                      label="Your answer"
                      value={answers[id] ?? ""}
                      onChange={(v) => setAnswers({ ...answers, [id]: v })}
                      area
                      rows={3}
                      max={20000}
                    />
                  )}
                </fieldset>
              );
            })}
            <p className="text-sm">
              Answered {answered} of {questions.length}.
            </p>
            <Go
              busy={act.busy}
              disabled={answered === 0}
              onClick={() =>
                void act
                  .run(
                    Q.postSubmissionsMcq,
                    "POST",
                    {
                      assessmentId: live.id,
                      responses: Object.entries(answers)
                        .filter(([, v]) => v.trim())
                        .map(([questionId, answerGiven]) => ({ questionId, answerGiven })),
                    },
                    "Your answers were handed in.",
                  )
                  .then((ok) => ok && setDone("handed"))
              }
            >
              Hand in my answers
            </Go>
          </form>
        ) : (
          !take.busy && (
            <FormCard
              title="Hand in a written answer"
              submit="Hand in"
              busy={act.busy}
              disabled={text.trim().length < 2}
              onSubmit={async () => {
                if (
                  await act.run(
                    Q.postSubmissions,
                    "POST",
                    { assessmentId: live.id, textAnswer: text.trim() },
                    "Your answer was handed in.",
                  )
                ) {
                  setText("");
                  setDone("handed");
                }
              }}
            >
              <Field
                label="Your answer"
                value={text}
                onChange={setText}
                area
                rows={8}
                max={50000}
              />
            </FormCard>
          )
        )}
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
        <Go
          quiet
          disabled={!done && answered > 0}
          onClick={async () => {
            if (
              await act.run(
                Q.patchSessionsEnd(live.id),
                "PATCH",
                undefined,
                "Your sitting has ended.",
              )
            )
              setLive(null);
          }}
        >
          End my sitting
        </Go>
        {!done && answered > 0 && (
          <p className="text-xs text-ink/60">
            Ending is off until you have handed in your answers.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {start.err && <Banner tone="danger">{start.err}</Banner>}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have no assessments to sit right now.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => {
                const open = str(a.availability) === "open" || str(a.availability) === "available";
                return (
                  <li key={str(a.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(a.title)}</span>
                      <StatusPill status={str(a.availability)} />
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(a.courseTitle)} · {num(a.totalMarks)} marks
                      {a.durationMinutes ? ` · ${num(a.durationMinutes)} minutes` : ""} ·{" "}
                      {num(a.attemptsRemaining)} attempt{num(a.attemptsRemaining) === 1 ? "" : "s"}{" "}
                      left
                    </p>
                    {str(a.availabilityMessage) && (
                      <p className="text-xs text-ink/70">{str(a.availabilityMessage)}</p>
                    )}
                    <div className="mt-2">
                      <Go
                        busy={start.busy}
                        disabled={!open || num(a.attemptsRemaining) < 1}
                        onClick={() => void begin(a)}
                      >
                        Start sitting
                      </Go>
                    </div>
                    {!open && (
                      <p className="mt-1 text-xs text-ink/60">
                        Starting is off because this assessment is not open to you now.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <Panel title="Before you start">
        <p className="text-sm">
          The timer starts when you press Start sitting and cannot be paused. Check your connection
          first.
        </p>
      </Panel>
    </div>
  );
}

export { rec };
