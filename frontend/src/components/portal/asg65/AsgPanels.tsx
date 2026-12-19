// A65 ASG — Assignment release, deadline grants, hand-in and text notes. Real routes (under /assignments): GET /course/:courseId, GET /:id, POST /:id/publish, POST /:id/restore,
// GET /:id/submissions, POST /:id/extensions/grant, GET /submissions/:sid, PUT /submissions/:sid/annotations, POST /:id/submit, GET /:id/mine.
import { useRef, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { A5 } from "./asgRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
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

function useAssignmentChoice() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [asg, setAsg] = useState("");
  const list = useGet<unknown>(course ? A5.getCourse(course) : null, [course]);
  const rows = rowsOf(list.data, "items", "assignments");
  const picker = (
    <div className="grid gap-2 sm:grid-cols-2">
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setAsg("");
        }}
        options={courses.options}
        none="Choose a course…"
      />
      {course && (
        <Loaded q={list}>
          {() => (
            <Choose1
              label="Assignment"
              value={asg}
              onChange={setAsg}
              options={rows.map((a) => ({ id: str(a.id), label: str(a.title) }))}
              none={rows.length ? "Choose an assignment…" : "No assignment"}
            />
          )}
        </Loaded>
      )}
    </div>
  );
  return { picker, asg, course };
}

export function ReleasePanel() {
  const { picker, asg } = useAssignmentChoice();
  const [n, setN] = useState(0);
  const one = useGet<unknown>(asg ? A5.getRoot(asg) : null, [asg, n]);
  const act = useAction(() => setN((x) => x + 1));
  const d = rec(one.data);
  const state = str(d.status) || (bool(d.published) ? "PUBLISHED" : "DRAFT");
  const archived = !!str(d.archivedAt) || state === "ARCHIVED";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {picker}
      {asg && (
        <Loaded q={one}>
          {() => (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold">{str(d.title)}</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <StatusPill status={archived ? "Archived" : state} />
                <span>Due {stamp(str(d.dueAt))}</span>
                <span>{num(d.totalMarks)} marks</span>
              </div>
              <p className="text-sm text-ink/80">{str(d.instructions ?? d.description)}</p>
              <div className="flex flex-wrap gap-2">
                {archived ? (
                  <TwoStep
                    label="Bring it back"
                    sure="Yes, restore this assignment"
                    onYes={() =>
                      void act.run(A5.postRestore(asg), "POST", {}, "Assignment restored.")
                    }
                  />
                ) : state === "DRAFT" || state === "draft" ? (
                  <TwoStep
                    label="Publish to learners"
                    sure="Yes, publish it now"
                    onYes={() =>
                      void act.run(
                        A5.postPublish(asg),
                        "POST",
                        {},
                        "Published. Learners can see it.",
                      )
                    }
                  />
                ) : (
                  <p className="text-sm text-ink/70">
                    It is already visible to learners. Use the marking desk to withdraw it.
                  </p>
                )}
              </div>
              {!archived && (state === "DRAFT" || state === "draft") && (
                <p className="text-xs text-ink/60">
                  Learners cannot see the assignment until you publish it.
                </p>
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function ExtensionGrantPanel() {
  const { picker, asg } = useAssignmentChoice();
  const [n, setN] = useState(0);
  const tracker = useGet<unknown>(asg ? A5.getSubmissions(asg) : null, [asg, n]);
  const one = useGet<unknown>(asg ? A5.getRoot(asg) : null, [asg]);
  const act = useAction(() => setN((x) => x + 1));
  const [stu, setStu] = useState("");
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(tracker.data, "items", "rows", "students");
  const due = str(rec(one.data).dueAt);
  const newDue = when ? new Date(when) : null;
  const problem = !stu
    ? "Choose the learner."
    : !when
      ? "Choose the new deadline."
      : due && newDue && newDue <= new Date(due)
        ? "The new deadline must be after the current one."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>Gives one learner a later deadline without changing it for everyone else.</Banner>
      {picker}
      {asg && (
        <>
          {due && <p className="text-sm">Current deadline: {stamp(due)}</p>}
          <Loaded q={tracker}>
            {() =>
              rows.length === 0 ? (
                <Empty>No learner is enrolled for this assignment.</Empty>
              ) : (
                <Choose1
                  label="Learner"
                  value={stu}
                  onChange={setStu}
                  options={rows.map((r) => ({
                    id: str(r.studentUserId),
                    label: `${str(r.fullName)} (${str(r.studentNumber)}) — ${str(r.status).toLowerCase().replace(/_/g, " ")}${str(r.extensionStatus) ? `, extension ${str(r.extensionStatus).toLowerCase()}` : ""}`,
                  }))}
                  none="Choose a learner…"
                  wide
                />
              )
            }
          </Loaded>
          <FormCard
            title="Grant the later deadline"
            submit="Grant it"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  A5.postExtensionsGrant(asg),
                  "POST",
                  {
                    studentUserId: stu,
                    grantedDueAt: new Date(when).toISOString(),
                    note: note.trim() || undefined,
                  },
                  "Deadline granted.",
                )
              ) {
                setWhen("");
                setNote("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Granting is off because: {problem}</p>}
            <Field label="New deadline" type="datetime-local" value={when} onChange={setWhen} />
            <Field
              label="Note to the learner (optional)"
              value={note}
              onChange={setNote}
              max={500}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

type Note = { start: number; end: number; comment: string };
export function TextNotesPanel() {
  const { picker, asg } = useAssignmentChoice();
  const tracker = useGet<unknown>(asg ? A5.getSubmissions(asg) : null, [asg]);
  const [sid, setSid] = useState("");
  const sub = useGet<unknown>(sid ? `/assignments/submissions/${sid}` : null, [sid]);
  const act = useAction();
  const [notes, setNotes] = useState<Note[]>([]);
  const [comment, setComment] = useState("");
  const [sel, setSel] = useState<[number, number]>([0, 0]);
  const [loaded, setLoaded] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const d = rec(sub.data);
  const text = str(d.textAnswer);
  if (sub.data && loaded !== sid) {
    setLoaded(sid);
    setNotes(
      asArr<Rec>(d.annotations)
        .filter((a) => typeof a.start === "number")
        .map((a) => ({ start: num(a.start), end: num(a.end), comment: str(a.comment) })),
    );
  }
  const rows = rowsOf(tracker.data, "items", "rows", "students").filter((r) => str(r.submissionId));
  const addBad =
    sel[1] <= sel[0]
      ? "Select some of the learner’s text first."
      : comment.trim().length < 1
        ? "Write the note."
        : notes.length >= 100
          ? "At most 100 notes."
          : "";
  const kept = asArr<Rec>(d.annotations).filter((a) => typeof a.assetId === "string");
  return (
    <div className="space-y-4">
      <Status act={act} />
      {picker}
      {asg && (
        <Loaded q={tracker}>
          {() =>
            rows.length === 0 ? (
              <Empty>No submission yet.</Empty>
            ) : (
              <Choose1
                label="Submission"
                value={sid}
                onChange={(v) => {
                  setSid(v);
                  setLoaded("");
                }}
                options={rows.map((r) => ({
                  id: str(r.submissionId),
                  label: `${str(r.fullName)} — ${str(r.status).toLowerCase().replace(/_/g, " ")}`,
                }))}
                none="Choose a submission…"
                wide
              />
            )
          }
        </Loaded>
      )}
      {sid && (
        <Loaded q={sub}>
          {() =>
            !text ? (
              <Empty>
                This submission has no typed text. Notes on uploaded files are made in the marking
                desk.
              </Empty>
            ) : (
              <div className="space-y-3">
                <label htmlFor="asg-text" className="block text-sm font-medium">
                  Learner’s text. Select the words you want to comment on.
                </label>
                <textarea
                  id="asg-text"
                  ref={ref}
                  readOnly
                  rows={10}
                  className="w-full rounded border border-line bg-cream p-2 text-sm"
                  value={text}
                  onSelect={(e) =>
                    setSel([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])
                  }
                />
                <p className="text-xs text-ink/60">
                  {sel[1] > sel[0]
                    ? `Selected: “${text.slice(sel[0], Math.min(sel[1], sel[0] + 80))}${sel[1] - sel[0] > 80 ? "…" : ""}”`
                    : "Nothing selected."}
                </p>
                <Field label="Your note" value={comment} onChange={setComment} area max={1000} />
                {addBad && <p className="text-xs text-ink/60">Adding is off because: {addBad}</p>}
                <Go
                  disabled={!!addBad}
                  onClick={() => {
                    setNotes(
                      [...notes, { start: sel[0], end: sel[1], comment: comment.trim() }].sort(
                        (a, b) => a.start - b.start,
                      ),
                    );
                    setComment("");
                  }}
                >
                  Add the note
                </Go>
                <Section title={`Notes (${notes.length})`}>
                  {notes.length === 0 ? (
                    <Empty>No note yet.</Empty>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {notes.map((n, i) => (
                        <li
                          key={i}
                          className="flex flex-wrap items-start justify-between gap-2 rounded border border-line bg-white p-2"
                        >
                          <span>
                            <span className="text-xs text-ink/60">
                              “{text.slice(n.start, Math.min(n.end, n.start + 60))}
                              {n.end - n.start > 60 ? "…" : ""}”
                            </span>
                            <br />
                            {n.comment}
                          </span>
                          <TwoStep
                            label="Remove"
                            sure="Yes, remove"
                            danger
                            onYes={() => setNotes(notes.filter((_, j) => j !== i))}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
                <Go
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      A5.putSubmissionsAnnotations(sid),
                      "PUT",
                      {
                        annotations: [
                          ...notes,
                          ...kept.map((a) => ({
                            assetId: str(a.assetId),
                            page: num(a.page),
                            comment: str(a.comment),
                          })),
                        ],
                      },
                      "Notes saved. The learner sees them with their feedback.",
                    )
                  }
                >
                  Save the notes
                </Go>
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function HandInPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const list = useGet<unknown>(course ? A5.getCourse(course) : null, [course]);
  const [asg, setAsg] = useState("");
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(asg ? A5.getMine(asg) : null, [asg, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [ai, setAi] = useState(false);
  const rows = rowsOf(list.data, "items", "assignments");
  const m = rec(mine.data);
  const versions = rowsOf(m.versions);
  const problem = !asg
    ? "Choose the assignment."
    : text.trim().length < 1 && asArr(m.files).length === 0
      ? "Write your answer, or upload files first."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Choose1
          label="Course"
          value={course}
          onChange={(v) => {
            setCourse(v);
            setAsg("");
          }}
          options={courses.options}
          none="Choose a course…"
        />
        {course && (
          <Loaded q={list}>
            {() => (
              <Choose1
                label="Assignment"
                value={asg}
                onChange={setAsg}
                options={rows.map((a) => ({
                  id: str(a.id),
                  label: `${str(a.title)} — due ${dayOnly(str(a.dueAt))}`,
                }))}
                none="Choose an assignment…"
              />
            )}
          </Loaded>
        )}
      </div>
      {asg && (
        <>
          <Loaded q={mine}>
            {() =>
              mine.data == null ? (
                <p className="text-sm text-ink/70">You have not handed in yet.</p>
              ) : (
                <div className="space-y-2">
                  <Tally
                    items={[
                      { k: "Versions sent", v: num(m.versionCount) },
                      {
                        k: "Status",
                        v: m.isDraft ? "Draft" : m.isLate ? "Handed in late" : "Handed in",
                      },
                    ]}
                  />
                  {versions.length > 0 && (
                    <ul className="text-xs text-ink/70">
                      {versions.map((v) => (
                        <li key={num(v.versionNo)}>
                          Version {num(v.versionNo)} · {stamp(str(v.submittedAt))}
                          {bool(v.isLate) && " · late"}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            }
          </Loaded>
          <FormCard
            title="Hand in"
            submit="Hand in my work"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  A5.postSubmit(asg),
                  "POST",
                  {
                    textAnswer: text.trim() || null,
                    aiAssisted: ai || undefined,
                    note: note.trim() || undefined,
                  },
                  "Handed in. You can hand in a new version until the deadline.",
                )
              ) {
                setText("");
                setNote("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Handing in is off because: {problem}</p>}
            <Field label="Your answer" value={text} onChange={setText} area />
            <Field
              label="Note to the trainer (optional)"
              value={note}
              onChange={setNote}
              max={500}
            />
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> I
              used an AI tool to help with this work
            </label>
          </FormCard>
        </>
      )}
    </div>
  );
}
