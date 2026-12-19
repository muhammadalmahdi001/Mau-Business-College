// A51 — the trainer's quiz desk: mark written answers, see every student's attempts, grant extensions, answer question reports, regrade and release results.
// Authoring stays in the Quiz Builder; this screen is for running a quiz once students are taking it. Student names come from the roster, never typed IDs.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  toIso,
  useAction,
  useGet,
  when,
  words,
} from "../../components/portal/ui51";
import RelatedTools from "../../components/portal/RelatedTools";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

type Course = { id: string; title: string };
type Quiz = {
  id: string;
  title: string;
  published?: boolean;
  status?: string;
  submissionCount?: number;
  _count?: { submissions: number };
};
type MItem = {
  questionId: string;
  type: string;
  stem: string | null;
  prompt: string;
  maxMarks: number;
  answer: unknown;
  modelAnswer?: unknown;
};
type MAttempt = {
  submissionId: string;
  studentName: string;
  studentNumber: string | null;
  submittedAt: string;
  items: MItem[];
};
type Queue = { pendingAttempts: number; attempts: MAttempt[] };
type Attempts = {
  gradingMethod: string;
  totalMarks: number;
  students: {
    studentUserId: string;
    studentName: string;
    studentNumber: string | null;
    attempts: number;
    scores: (number | null)[];
    officialGrade: number | null;
    pendingMarking: number;
    lastSubmittedAt: string;
  }[];
};
type Elig = { studentUserId: string; studentName: string; studentNumber: string }[];
type Ext = {
  id: string;
  studentUserId: string;
  studentName: string;
  studentNumber: string | null;
  extraAttempts: number;
  extendedCloseAt: string | null;
  reason: string;
}[];
type Rep = {
  id: string;
  prompt: string;
  category: string;
  message: string;
  status: string;
  resolution?: string | null;
}[];
const TABS = [
  { id: "marking", label: "Marking" },
  { id: "attempts", label: "Attempts" },
  { id: "ext", label: "Extensions" },
  { id: "reports", label: "Question reports" },
  { id: "results", label: "Regrade and release" },
];
const show = (v: unknown) =>
  typeof v === "string" ? v : v === null || v === undefined ? "No answer" : JSON.stringify(v);

function Marking({ q }: { q: string }) {
  const queue = useGet<Queue>(`/quizzes/${q}/marking-queue`);
  const act = useAction(queue.reload);
  const [m, setM] = useState<Record<string, { marks: string; feedback: string }>>({});
  const key = (s: string, i: string) => `${s}:${i}`;
  return (
    <PortalSection title="Answers waiting for a mark">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={queue}>
        {(d) =>
          d.attempts.length === 0 ? (
            <EmptyState title="Nothing to mark" hint="All written answers have a mark." />
          ) : (
            <ul className="space-y-4">
              {d.attempts.map((a) => (
                <li key={a.submissionId} className="border border-line p-3">
                  <p className="font-medium">
                    {a.studentName}
                    {a.studentNumber ? ` · ${a.studentNumber}` : ""}
                  </p>
                  <p className="text-xs text-ink/60">Submitted {when(a.submittedAt)}</p>
                  <div className="mt-2 space-y-3">
                    {a.items.map((it) => {
                      const k = key(a.submissionId, it.questionId);
                      const v = m[k] ?? { marks: "", feedback: "" };
                      return (
                        <div key={it.questionId} className="bg-cream/50 p-3 text-sm">
                          <p className="font-medium">{it.stem ?? it.prompt}</p>
                          <p className="mt-1 whitespace-pre-wrap border-l-2 border-navy pl-2">
                            {show(it.answer)}
                          </p>
                          {it.modelAnswer ? (
                            <p className="mt-1 text-xs text-ink/65">
                              Model answer: {show(it.modelAnswer)}
                            </p>
                          ) : null}
                          <div className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr]">
                            <Row label={`Mark out of ${it.maxMarks}`}>
                              {(id) => (
                                <input
                                  id={id}
                                  type="number"
                                  min={0}
                                  max={it.maxMarks}
                                  step="0.5"
                                  className="input w-full"
                                  value={v.marks}
                                  onChange={(e) =>
                                    setM({ ...m, [k]: { ...v, marks: e.target.value } })
                                  }
                                />
                              )}
                            </Row>
                            <Row label="Feedback (optional)">
                              {(id) => (
                                <input
                                  id={id}
                                  className="input w-full"
                                  maxLength={2000}
                                  value={v.feedback}
                                  onChange={(e) =>
                                    setM({ ...m, [k]: { ...v, feedback: e.target.value } })
                                  }
                                />
                              )}
                            </Row>
                          </div>
                          <button
                            type="button"
                            className="btn-primary mt-2 disabled:opacity-50"
                            disabled={
                              act.busy ||
                              v.marks === "" ||
                              Number(v.marks) > it.maxMarks ||
                              Number(v.marks) < 0
                            }
                            onClick={() =>
                              void act.run(
                                `/quizzes/${q}/submissions/${a.submissionId}/marks`,
                                "PUT",
                                {
                                  marks: [
                                    {
                                      questionId: it.questionId,
                                      marks: Number(v.marks),
                                      ...(v.feedback ? { feedback: v.feedback } : {}),
                                    },
                                  ],
                                },
                                "Mark saved.",
                              )
                            }
                          >
                            Save mark
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </PortalSection>
  );
}

function AttemptsTab({ q }: { q: string }) {
  const a = useGet<Attempts>(`/quizzes/${q}/attempts`);
  return (
    <PortalSection title="Every student's attempts">
      <Loaded q={a}>
        {(d) =>
          d.students.length === 0 ? (
            <EmptyState
              title="No attempts yet"
              hint="Attempts show here as soon as a student starts this quiz."
            />
          ) : (
            <>
              <p className="mb-2 text-sm text-ink/70">
                Official grade uses: {words(d.gradingMethod)}. Quiz is out of {d.totalMarks}.
              </p>
              <ul className="space-y-2 md:hidden">
                {d.students.map((s) => (
                  <li key={s.studentUserId} className="border border-line p-3 text-sm">
                    <p className="font-medium">{s.studentName}</p>
                    <p className="text-xs text-ink/60">{s.studentNumber}</p>
                    <p>
                      {s.attempts} attempt{s.attempts === 1 ? "" : "s"} · official{" "}
                      {s.officialGrade ?? "pending"}
                    </p>
                    {s.pendingMarking > 0 && <Badge tone="warn">{s.pendingMarking} to mark</Badge>}
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto border border-line md:block">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Attempts by student</caption>
                  <thead className="bg-cream text-xs uppercase">
                    <tr>
                      <th scope="col" className="p-2">
                        Student
                      </th>
                      <th scope="col" className="p-2">
                        Attempts
                      </th>
                      <th scope="col" className="p-2">
                        Scores
                      </th>
                      <th scope="col" className="p-2">
                        Official grade
                      </th>
                      <th scope="col" className="p-2">
                        Last submitted
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.students.map((s) => (
                      <tr key={s.studentUserId} className="border-t border-line">
                        <th scope="row" className="p-2 font-normal">
                          {s.studentName}
                          <span className="block text-xs text-ink/60">{s.studentNumber}</span>
                        </th>
                        <td className="p-2">{s.attempts}</td>
                        <td className="p-2">{s.scores.map((x) => x ?? "?").join(", ")}</td>
                        <td className="p-2">
                          {s.officialGrade ?? "Pending"}
                          {s.pendingMarking > 0 && (
                            <Badge tone="warn">{s.pendingMarking} to mark</Badge>
                          )}
                        </td>
                        <td className="p-2">{when(s.lastSubmittedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        }
      </Loaded>
    </PortalSection>
  );
}

function Extensions({ q }: { q: string }) {
  const ext = useGet<Ext>(`/quizzes/${q}/extensions`);
  const elig = useGet<Elig>(`/quizzes/${q}/eligible-students`);
  const act = useAction(ext.reload);
  const [who, setWho] = useState("");
  const [att, setAtt] = useState("1");
  const [close, setClose] = useState("");
  const [why, setWhy] = useState("");
  return (
    <>
      <PortalSection title="Extensions granted">
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={ext}>
          {(l) =>
            l.length === 0 ? (
              <EmptyState
                title="No extensions"
                hint="Extra time or extra attempts you grant to individual students are listed here."
              />
            ) : (
              <ul className="divide-y divide-line border border-line">
                {l.map((x) => (
                  <li
                    key={x.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  >
                    <span>
                      <strong>{x.studentName}</strong> {x.studentNumber}
                      <span className="block text-xs text-ink/65">
                        {x.extraAttempts
                          ? `${x.extraAttempts} extra attempt${x.extraAttempts === 1 ? "" : "s"}`
                          : ""}
                        {x.extendedCloseAt ? ` · closes ${when(x.extendedCloseAt)}` : ""} ·{" "}
                        {x.reason}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="text-red-800 underline"
                      onClick={async () =>
                        (await confirmAction(`Withdraw the extension for ${x.studentName}?`)) &&
                        void act.run(
                          `/quizzes/${q}/extensions/${x.studentUserId}`,
                          "DELETE",
                          undefined,
                          "Extension withdrawn.",
                        )
                      }
                    >
                      Withdraw
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </PortalSection>
      <PortalSection title="Grant an extension">
        <form
          className="grid gap-3 sm:grid-cols-2"
          aria-label="Grant an extension"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `/quizzes/${q}/extensions/${who}`,
                "PUT",
                {
                  extraAttempts: Number(att),
                  ...(close ? { extendedCloseAt: toIso(close) } : {}),
                  reason: why,
                },
                "Extension granted. The student was notified.",
              )
            ) {
              setWho("");
              setWhy("");
              setClose("");
            }
          }}
        >
          <Row label="Student">
            {(id) => (
              <select
                id={id}
                className="input w-full"
                required
                value={who}
                onChange={(e) => setWho(e.target.value)}
              >
                <option value="">Choose a student…</option>
                {(elig.data ?? []).map((s) => (
                  <option key={s.studentUserId} value={s.studentUserId}>
                    {s.studentName} · {s.studentNumber}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <Row label="Extra attempts (0 to 10)">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                max={10}
                className="input w-full"
                value={att}
                onChange={(e) => setAtt(e.target.value)}
              />
            )}
          </Row>
          <Row label="Later closing time (optional)">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                className="input w-full"
                value={close}
                onChange={(e) => setClose(e.target.value)}
              />
            )}
          </Row>
          <Row label="Reason" hint="The student sees this.">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                required
                minLength={3}
                maxLength={500}
                value={why}
                onChange={(e) => setWhy(e.target.value)}
              />
            )}
          </Row>
          <div className="sm:col-span-2">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !who}>
              Grant extension
            </button>
          </div>
        </form>
      </PortalSection>
    </>
  );
}

function Reports({ q }: { q: string }) {
  const r = useGet<Rep>(`/quizzes/${q}/reports`);
  const act = useAction(r.reload);
  const [note, setNote] = useState<Record<string, string>>({});
  return (
    <PortalSection title="Problems students reported with questions">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={r}>
        {(l) =>
          l.length === 0 ? (
            <EmptyState
              title="No reports"
              hint="Question problems that students flag during or after the quiz will be listed here."
            />
          ) : (
            <ul className="space-y-3">
              {l.map((x) => (
                <li key={x.id} className="border border-line p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{x.prompt}</span>
                    <Badge tone={x.status === "open" ? "warn" : "ok"}>{words(x.status)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink/60">{words(x.category)}</p>
                  <p className="mt-1">{x.message}</p>
                  {x.resolution && (
                    <p className="mt-1 text-xs text-ink/65">Your reply: {x.resolution}</p>
                  )}
                  {x.status === "open" && (
                    <div className="mt-2 space-y-2">
                      <label className="block text-xs">
                        Reply to the student
                        <input
                          className="input mt-1 w-full"
                          maxLength={1000}
                          value={note[x.id] ?? ""}
                          onChange={(e) => setNote({ ...note, [x.id]: e.target.value })}
                        />
                      </label>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() =>
                            void act.run(
                              `/quizzes/reports/${x.id}`,
                              "PATCH",
                              { status: "resolved", resolution: note[x.id] },
                              "Marked as resolved.",
                            )
                          }
                        >
                          Resolved
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() =>
                            void act.run(
                              `/quizzes/reports/${x.id}`,
                              "PATCH",
                              { status: "dismissed", resolution: note[x.id] },
                              "Dismissed.",
                            )
                          }
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </PortalSection>
  );
}

function Results({ q }: { q: string }) {
  const act = useAction();
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [err, setErr] = useState("");
  const regrade = async (apply: boolean) => {
    setErr("");
    try {
      const out = await apiFetch<Record<string, unknown>>(`/quizzes/${q}/regrade`, {
        method: "POST",
        body: JSON.stringify({ apply }),
      });
      setPreview(apply ? null : out);
      act.clear();
      if (apply) setErr("");
    } catch (e) {
      setPreview(null);
      setErr((e as Error).message || "Regrade failed.");
    }
  };
  return (
    <PortalSection title="Regrade and release">
      <Notice msg={act.msg} err={act.err || err} />
      <div className="space-y-5 text-sm">
        <div>
          <h3 className="font-medium">Regrade after changing an answer key</h3>
          <p className="text-ink/70">
            Preview what would change first. Nothing is saved until you apply.
          </p>
          <div className="mt-2 flex gap-3">
            <button type="button" className="btn-secondary" onClick={() => void regrade(false)}>
              Preview changes
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!preview}
              onClick={async () =>
                (await confirmAction("Apply the regrade to every attempt?")) && void regrade(true)
              }
            >
              Apply regrade
            </button>
          </div>
          {preview && (
            <dl className="mt-2 grid gap-1 border border-line p-3 sm:grid-cols-2">
              {Object.entries(preview)
                .filter(([, v]) => typeof v !== "object")
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-ink/65">
                      {words(k.replace(/([A-Z])/g, " $1").toLowerCase())}
                    </dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
            </dl>
          )}
        </div>
        <div className="border-t border-line pt-4">
          <h3 className="font-medium">Release results to students</h3>
          <p className="text-ink/70">
            Students are told when results are released. If attempts still need marking you will be
            asked to confirm.
          </p>
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              className="btn-primary"
              onClick={async () => {
                if (
                  !(await act.run(
                    `/quizzes/${q}/results/publish`,
                    "POST",
                    { notify: true },
                    "Results released. Students were notified.",
                  ))
                ) {
                  /* the message above says how many still need marking */
                }
              }}
            >
              Release results
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={async () =>
                (await confirmAction("Hide results from students again?")) &&
                void act.run(
                  `/quizzes/${q}/results/unpublish`,
                  "POST",
                  undefined,
                  "Results hidden from students.",
                )
              }
            >
              Hide results
            </button>
          </div>
          <p className="mt-2 text-xs text-ink/60">
            Marks cannot be changed once the results have been approved by your institution.
          </p>
        </div>
      </div>
    </PortalSection>
  );
}

export default function TrainerQuizDesk() {
  const userName = useCurrentUserName();
  const courses = useGet<Course[]>("/trainer-self/courses");
  const [course, setCourse] = useState("");
  const quizzes = useGet<Quiz[]>(course ? `/quizzes/course/${course}` : null);
  const [quiz, setQuiz] = useState("");
  const [tab, setTab] = useState("marking");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Quiz desk</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Run a quiz once students are taking it. To write or edit questions use the{" "}
        <Link className="text-navy underline" to="/trainer/quiz-builder">
          Quiz Builder
        </Link>
        .
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Row label="Course">
          {(id) => (
            <select
              id={id}
              className="input w-full"
              value={course}
              onChange={(e) => {
                setCourse(e.target.value);
                setQuiz("");
              }}
            >
              <option value="">Choose a course…</option>
              {(courses.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </Row>
        <Row label="Quiz">
          {(id) => (
            <select
              id={id}
              className="input w-full"
              value={quiz}
              disabled={!course}
              onChange={(e) => setQuiz(e.target.value)}
            >
              <option value="">{course ? "Choose a quiz…" : "Choose a course first"}</option>
              {(quizzes.data ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
        </Row>
      </div>
      {courses.err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {courses.err}
        </p>
      )}
      {quiz ? (
        <>
          <div className="mt-4">
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Quiz desk" />
          </div>
          <TabPanel id={tab} key={`${quiz}-${tab}`}>
            {tab === "marking" && <Marking q={quiz} />}
            {tab === "attempts" && <AttemptsTab q={quiz} />}
            {tab === "ext" && <Extensions q={quiz} />}
            {tab === "reports" && <Reports q={quiz} />}
            {tab === "results" && <Results q={quiz} />}
          </TabPanel>
        </>
      ) : (
        <div className="mt-6">
          <EmptyState
            title="Choose a course and a quiz"
            hint="Marking, attempts, extensions and results appear here."
          />
        </div>
      )}
      <RelatedTools area="trainerQuizzes" />
    </PortalShell>
  );
}
