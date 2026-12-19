// A52 — trainer exam tools: readiness and sending for approval, marking, practical scoring, a text-similarity check, incident reports and extra-time requests.
// Real routes: /exams/assessments/:id/*, /exams/submissions/:id/*, /exam-ops/incidents and /exam-ops/time-requests. Assessment and student are chosen from lists.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import {
  Facts,
  OPTS,
  Pick,
  Records,
  asRows,
  localToIso,
  show,
  type Rec,
} from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

type Asm = { id: string; title: string; type: string; totalMarks: number; isDraft: boolean };
type Course = { id: string; title: string; assessments: Asm[] };
const TABS = [
  { id: "ready", label: "Ready to approve?" },
  { id: "mark", label: "Marking" },
  { id: "practical", label: "Practical scores" },
  { id: "incident", label: "Report an incident" },
  { id: "time", label: "Extra time" },
];
const CATS = [
  "malpractice",
  "impersonation",
  "technical_failure",
  "disruption",
  "illness",
  "paper_error",
  "other",
];
const rosterRows = (d: unknown): Rec[] =>
  asRows(d, "rows").length ? asRows(d, "rows") : asRows(d);

function Ready({ a }: { a: Asm }) {
  const r = useGet<Rec>(`/exams/assessments/${a.id}/readiness`, [a.id]);
  const stats = useGet<Rec>(`/exams/assessments/${a.id}/analytics`, [a.id]);
  const act = useAction(r.reload);
  return (
    <>
      <PortalSection title="Is it ready for approval?">
        <Loaded q={r}>
          {(d) => {
            const blockers = Array.isArray(d.blockers)
              ? (d.blockers as unknown[])
              : Array.isArray(d.problems)
                ? (d.problems as unknown[])
                : [];
            return (
              <div className="space-y-3">
                <p className="text-sm">
                  {d.ready === true || blockers.length === 0 ? (
                    <Badge tone="ok">Nothing is holding it back</Badge>
                  ) : (
                    <Badge tone="warn">
                      {blockers.length} thing{blockers.length === 1 ? "" : "s"} to sort out
                    </Badge>
                  )}
                </p>
                {blockers.length > 0 && (
                  <ul className="list-disc pl-5 text-sm">
                    {blockers.map((b, i) => (
                      <li key={i}>{show(b)}</li>
                    ))}
                  </ul>
                )}
                <Facts
                  data={Object.fromEntries(
                    Object.entries(d).filter(
                      ([k]) => !["blockers", "problems", "ready"].includes(k),
                    ),
                  )}
                />
              </div>
            );
          }}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
        <button
          type="button"
          className="btn-primary mt-3 disabled:opacity-50"
          disabled={act.busy}
          onClick={async () =>
            (await confirmAction(
              "Send these marks to the exam office for approval? You will not be able to change them afterwards.",
            )) &&
            void act.run(
              `/exams/assessments/${a.id}/submit-for-approval`,
              "PATCH",
              undefined,
              "Sent for approval.",
            )
          }
        >
          Send for approval
        </button>
      </PortalSection>
      <PortalSection title="How the class did">
        <Loaded q={stats}>{(d) => <Facts data={d} />}</Loaded>
      </PortalSection>
    </>
  );
}

function Mark({ a }: { a: Asm }) {
  const subs = useGet<unknown>(`/exams/assessments/${a.id}/submissions`, [a.id]);
  const act = useAction(subs.reload);
  const [score, setScore] = useState<Record<string, string>>({});
  const [fb, setFb] = useState<Record<string, string>>({});
  const [sim, setSim] = useState<Record<string, string>>({});
  async function check(id: string) {
    try {
      const r = await apiFetch<{ matches: { similarity: number }[]; note: string }>(
        `/exams/submissions/${id}/check-similarity`,
        { method: "POST" },
      );
      setSim((s) => ({
        ...s,
        [id]: r.matches.length
          ? `${r.matches.length} similar answer(s), closest ${Math.round(Math.max(...r.matches.map((m) => m.similarity)) * 100)}% word overlap. Confirm by hand before acting.`
          : "No similar answers found.",
      }));
    } catch (e) {
      setSim((s) => ({ ...s, [id]: (e as Error).message }));
    }
  }
  return (
    <PortalSection title={`Marking: ${a.title} (out of ${a.totalMarks})`}>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={subs}>
        {(d) => {
          const rows = asRows(d, "submissions").length ? asRows(d, "submissions") : asRows(d);
          return rows.length === 0 ? (
            <EmptyState
              title="No submissions yet"
              hint="Scripts and answers appear here once students have sat or handed in the assessment."
            />
          ) : (
            <ul className="space-y-3">
              {rows.map((r, i) => {
                const id = String(r.id);
                return (
                  <li key={id} className="border border-line p-3 text-sm">
                    <p className="font-medium">
                      {String(
                        r.candidate ??
                          r.studentName ??
                          (r.student as Rec | undefined)?.fullName ??
                          `Candidate ${i + 1}`,
                      )}{" "}
                      {r.score !== null && r.score !== undefined ? (
                        <Badge tone="ok">Marked: {String(r.score)}</Badge>
                      ) : (
                        <Badge tone="warn">Not marked</Badge>
                      )}
                      {r.integrityFlag ? <Badge tone="danger">Flagged</Badge> : null}
                    </p>
                    {typeof r.textAnswer === "string" && r.textAnswer && (
                      <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap border-l-2 border-line pl-2">
                        {r.textAnswer}
                      </p>
                    )}
                    <form
                      className="mt-2 flex flex-wrap items-end gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await act.run(
                          `/exams/submissions/${id}/grade`,
                          "PATCH",
                          { score: Number(score[id]), ...(fb[id] ? { feedback: fb[id] } : {}) },
                          "Mark saved.",
                        );
                      }}
                    >
                      <Row label={`Mark (0 to ${a.totalMarks})`}>
                        {(x) => (
                          <input
                            id={x}
                            type="number"
                            min={0}
                            max={a.totalMarks}
                            step="0.5"
                            className="input w-28"
                            required
                            value={
                              score[id] ??
                              (r.score !== null && r.score !== undefined ? String(r.score) : "")
                            }
                            onChange={(e) => setScore({ ...score, [id]: e.target.value })}
                          />
                        )}
                      </Row>
                      <Row label="Feedback (optional)">
                        {(x) => (
                          <input
                            id={x}
                            className="input w-64"
                            maxLength={5000}
                            value={fb[id] ?? ""}
                            onChange={(e) => setFb({ ...fb, [id]: e.target.value })}
                          />
                        )}
                      </Row>
                      <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
                        Save mark
                      </button>
                      {typeof r.textAnswer === "string" && r.textAnswer && (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() => void check(id)}
                        >
                          Check for copied text
                        </button>
                      )}
                    </form>
                    {sim[id] && (
                      <p role="status" className="mt-1 text-xs">
                        {sim[id]}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Loaded>
    </PortalSection>
  );
}

type Crit = { name: string; maxMarks: string; score: string };
function Practical({ a, courseId }: { a: Asm; courseId: string }) {
  const roster = useGet<unknown>(`/trainer-self/roster/${courseId}`, [courseId]);
  const done = useGet<unknown>(
    a.type === "PRACTICAL" ? `/exams/assessments/${a.id}/practical-scores` : null,
    [a.id],
  );
  const act = useAction(done.reload);
  const [stu, setStu] = useState("");
  const [crit, setCrit] = useState<Crit[]>([{ name: "", maxMarks: "", score: "" }]);
  const [fb, setFb] = useState("");
  if (a.type !== "PRACTICAL")
    return (
      <PortalSection title="Practical scores">
        <p className="text-sm text-ink/70">
          This assessment is not a practical. Choose a practical assessment to score it by criteria.
        </p>
      </PortalSection>
    );
  const set = (i: number, k: keyof Crit, v: string) =>
    setCrit(crit.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const total = crit.reduce((s, c) => s + (Number(c.score) || 0), 0);
  const max = crit.reduce((s, c) => s + (Number(c.maxMarks) || 0), 0);
  return (
    <>
      <PortalSection title="Score a practical by criteria">
        <form
          className="max-w-3xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `/exams/assessments/${a.id}/practical-score`,
                "POST",
                {
                  studentUserId: stu,
                  criteria: crit.map((c) => ({
                    name: c.name,
                    maxMarks: Number(c.maxMarks),
                    score: Number(c.score),
                  })),
                  ...(fb ? { feedback: fb } : {}),
                },
                "Practical score saved.",
              )
            ) {
              setStu("");
              setCrit([{ name: "", maxMarks: "", score: "" }]);
              setFb("");
            }
          }}
        >
          <Pick
            label="Student"
            required
            value={stu}
            onChange={setStu}
            options={rosterRows(roster.data).map((r) => ({
              id: String(r.userId),
              label: `${String(r.fullName ?? "Student")}${r.studentNumber ? ` · ${String(r.studentNumber)}` : ""}`,
            }))}
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Criteria</legend>
            {crit.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_6rem_6rem_auto] items-end gap-2">
                <input
                  aria-label={`Criterion ${i + 1} name`}
                  placeholder="e.g. Safe set-up"
                  className="input"
                  required
                  maxLength={200}
                  value={c.name}
                  onChange={(e) => set(i, "name", e.target.value)}
                />
                <input
                  aria-label="Out of"
                  placeholder="Out of"
                  type="number"
                  min={1}
                  className="input"
                  required
                  value={c.maxMarks}
                  onChange={(e) => set(i, "maxMarks", e.target.value)}
                />
                <input
                  aria-label="Score"
                  placeholder="Score"
                  type="number"
                  min={0}
                  step="0.5"
                  className="input"
                  required
                  value={c.score}
                  onChange={(e) => set(i, "score", e.target.value)}
                />
                <button
                  type="button"
                  className="text-red-800 underline disabled:opacity-40"
                  disabled={crit.length === 1}
                  onClick={() => setCrit(crit.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-navy underline"
              onClick={() => setCrit([...crit, { name: "", maxMarks: "", score: "" }])}
            >
              Add a criterion
            </button>
            <p className="text-sm">
              Total: {total} out of {max}
            </p>
          </fieldset>
          <Row label="Feedback (optional)">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={3}
                maxLength={5000}
                value={fb}
                onChange={(e) => setFb(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !stu}>
            Save score
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Scores already saved">
        <Loaded q={done}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["criteria"]}
              empty={<p className="text-sm text-ink/70">None yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Incident({ a, courseId }: { a: Asm; courseId: string }) {
  const roster = useGet<unknown>(`/trainer-self/roster/${courseId}`, [courseId]);
  const list = useGet<unknown>(`/exam-ops/incidents?assessmentId=${a.id}`, [a.id]);
  const act = useAction(list.reload);
  const [stu, setStu] = useState("");
  const [cat, setCat] = useState("");
  const [sev, setSev] = useState("medium");
  const [desc, setDesc] = useState("");
  const [loc, setLoc] = useState("");
  const [at, setAt] = useState("");
  const [wit, setWit] = useState("");
  return (
    <>
      <PortalSection title="Report something that happened during the exam">
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/exam-ops/incidents",
                "POST",
                {
                  assessmentId: a.id,
                  ...(stu ? { studentId: stu } : {}),
                  category: cat,
                  severity: sev,
                  description: desc,
                  ...(loc ? { location: loc } : {}),
                  occurredAt: localToIso(at),
                  ...(wit ? { witnesses: wit } : {}),
                },
                "Incident reported to the exam office.",
              )
            ) {
              setDesc("");
              setCat("");
              setStu("");
              setLoc("");
              setWit("");
              setAt("");
            }
          }}
        >
          <Pick label="Category" required value={cat} onChange={setCat} options={OPTS(CATS)} />
          <Pick
            label="Severity"
            value={sev}
            onChange={setSev}
            options={OPTS(["low", "medium", "high", "critical"])}
            none="Choose…"
          />
          <Pick
            label="Student involved (optional)"
            value={stu}
            onChange={setStu}
            options={rosterRows(roster.data).map((r) => ({
              id: String(r.studentId ?? r.id),
              label: `${String(r.fullName ?? "Student")}${r.studentNumber ? ` · ${String(r.studentNumber)}` : ""}`,
            }))}
            none="Not about one student"
          />
          <Row label="When did it happen?">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                className="input w-full"
                required
                value={at}
                onChange={(e) => setAt(e.target.value)}
              />
            )}
          </Row>
          <Row label="What happened?" hint="Facts only.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                maxLength={2000}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            )}
          </Row>
          <div className="grid gap-3 sm:grid-cols-2">
            <Row label="Where (optional)">
              {(id) => (
                <input
                  id={id}
                  className="input w-full"
                  maxLength={200}
                  value={loc}
                  onChange={(e) => setLoc(e.target.value)}
                />
              )}
            </Row>
            <Row label="Witnesses (optional)">
              {(id) => (
                <input
                  id={id}
                  className="input w-full"
                  maxLength={500}
                  value={wit}
                  onChange={(e) => setWit(e.target.value)}
                />
              )}
            </Row>
          </div>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !cat || !desc.trim() || !at}
          >
            Report
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Incidents on this exam">
        <Loaded q={list}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["reportedById", "sessionId", "witnesses"]}
              empty={<p className="text-sm text-ink/70">None reported.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Time({ a, courseId }: { a: Asm; courseId: string }) {
  const roster = useGet<unknown>(`/trainer-self/roster/${courseId}`, [courseId]);
  const act = useAction();
  const [stu, setStu] = useState("");
  const [min, setMin] = useState("15");
  const [reason, setReason] = useState("");
  return (
    <PortalSection title="Ask the exam office for extra time for one student">
      <form
        className="max-w-2xl space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              "/exam-ops/time-requests",
              "POST",
              { assessmentId: a.id, studentUserId: stu, minutes: Number(min), reason },
              "Request sent. The exam office will decide.",
            )
          ) {
            setReason("");
            setStu("");
          }
        }}
      >
        <Pick
          label="Student"
          required
          value={stu}
          onChange={setStu}
          options={rosterRows(roster.data).map((r) => ({
            id: String(r.userId),
            label: `${String(r.fullName ?? "Student")}${r.studentNumber ? ` · ${String(r.studentNumber)}` : ""}`,
          }))}
        />
        <Row label="Extra minutes">
          {(id) => (
            <input
              id={id}
              type="number"
              min={1}
              max={240}
              className="input w-28"
              required
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          )}
        </Row>
        <Row label="Why?">
          {(id) => (
            <textarea
              id={id}
              className="input w-full"
              rows={3}
              required
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Row>
        <Notice msg={act.msg} err={act.err} />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || !stu || !reason.trim()}
        >
          Send request
        </button>
      </form>
    </PortalSection>
  );
}

export default function TrainerExamTools() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("ready");
  const [cid, setCid] = useState("");
  const [aid, setAid] = useState("");
  const opts = useGet<Course[]>("/trainer-self/course-options");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Exam tools</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Mark, score practicals, send marks for approval, report incidents and ask for extra time.
        Choose the assessment first.
      </p>
      <Loaded q={opts}>
        {(courses) => {
          const course = courses.find((c) => c.id === cid);
          const a = course?.assessments.find((x) => x.id === aid) ?? null;
          return (
            <>
              <div className="mt-4 grid max-w-3xl gap-3 sm:grid-cols-2">
                <Pick
                  label="Class"
                  value={cid}
                  onChange={(v) => {
                    setCid(v);
                    setAid("");
                  }}
                  options={courses.map((c) => ({ id: c.id, label: c.title }))}
                />
                <Pick
                  label="Assessment"
                  value={aid}
                  onChange={setAid}
                  options={(course?.assessments ?? []).map((x) => ({
                    id: x.id,
                    label: `${x.title} (${x.type.toLowerCase()}${x.isDraft ? ", draft" : ""})`,
                  }))}
                  hint={
                    course && course.assessments.length === 0
                      ? "No assessments in this class."
                      : undefined
                  }
                />
              </div>
              {!a ? (
                <div className="mt-6">
                  <EmptyState
                    title="Choose an assessment"
                    hint="Pick a class, then an assessment."
                  />
                </div>
              ) : (
                <>
                  <div className="mt-4">
                    <Tabs tabs={TABS} value={tab} onChange={setTab} label="Exam tools" />
                  </div>
                  <TabPanel id={tab}>
                    {tab === "ready" && <Ready a={a} />}
                    {tab === "mark" && <Mark a={a} />}
                    {tab === "practical" && <Practical a={a} courseId={cid} />}
                    {tab === "incident" && <Incident a={a} courseId={cid} />}
                    {tab === "time" && <Time a={a} courseId={cid} />}
                  </TabPanel>
                </>
              )}
            </>
          );
        }}
      </Loaded>
      <RelatedTools area="trainerExams" />
    </PortalShell>
  );
}
