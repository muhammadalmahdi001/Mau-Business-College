// A65 CNT — Course content workbench: reviewing changed lessons, quick assignments, a learner's course completion, the content library, hand-ins and study-group chat.
// Real routes (under /content): GET /lessons/pending-review, PATCH /lessons/:id/approve, PATCH /lessons/:id/reject, POST /assignments, GET /assignments/course/:courseId, POST /assignments/submit,
// GET /assignments/:id/my-submission, GET /courses/:courseId/completion/:studentId, GET /library, GET /study-groups/course/:courseId, POST /study-groups/:id/join, GET|POST /study-groups/:id/posts.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Tally, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, FactList, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { Q2 } from "./cntRoutes";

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

export function LessonReviewPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(Q2.getLessonsPendingReview, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Learners keep seeing the last approved version of a lesson until you approve the change. If
        you refuse, the trainer is told and the last approved version stays.
      </Banner>
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No lesson is waiting for review.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((l) => {
                const id = str(l.id);
                const w = note[id] ?? "";
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(l.title)}</span>
                      <span className="text-xs">
                        {str(l.courseTitle)} · {nice(str(l.contentType))}
                      </span>
                    </div>
                    <p className="text-xs text-ink/65">
                      {l.previousVersion
                        ? "A changed version of an approved lesson."
                        : "A new lesson that has never been approved."}
                    </p>
                    <Field
                      label="Note for the trainer (needed to refuse)"
                      value={w}
                      onChange={(v) => setNote({ ...note, [id]: v })}
                      max={500}
                    />
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Go
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            Q2.patchLessonsApprove(id),
                            "PATCH",
                            { note: w.trim() || undefined },
                            "Approved and visible to learners.",
                          )
                        }
                      >
                        Approve
                      </Go>
                      <TwoStep
                        label="Refuse"
                        sure="Yes, refuse"
                        danger
                        disabled={w.trim().length < 5}
                        onYes={() =>
                          void act.run(
                            Q2.patchLessonsReject(id),
                            "PATCH",
                            { note: w.trim() },
                            "Refused. The trainer has been told.",
                          )
                        }
                      />
                    </div>
                    {w.trim().length < 5 && (
                      <p className="text-xs text-ink/60">
                        Refusing is off until you write why (5+ letters).
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function QuickAssignmentPanel() {
  const t = useTeachingCourses();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(course ? Q2.getAssignmentsCourse(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [ins, setIns] = useState("");
  const [due, setDue] = useState("");
  const [marks, setMarks] = useState("100");
  const rows = rowsOf(list.data);
  const problem = !course
    ? "Choose the course."
    : title.trim().length < 2
      ? "Give it a title."
      : ins.trim().length < 2
        ? "Write the instructions."
        : !due || new Date(due) <= new Date()
          ? "Choose a deadline in the future."
          : !(Number(marks) > 0 && Number.isInteger(Number(marks)))
            ? "Total marks must be a whole number above zero."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        For a simple one-off task. Use the assignment centre for groups, rubrics, resubmission rules
        and file types.
      </Banner>
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={t.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>This course has no assignments.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((a) => (
                  <li
                    key={str(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(a.title)} · {num(a.totalMarks)} marks
                    </span>
                    <span className="flex gap-2 text-xs">
                      due {stamp(str(a.dueAt))} <StatusPill status={str(a.status, "published")} />
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      <FormCard
        title="Set a new assignment"
        submit="Set it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              Q2.postAssignments,
              "POST",
              {
                courseId: course,
                title: title.trim(),
                instructions: ins.trim(),
                dueAt: new Date(due).toISOString(),
                totalMarks: Number(marks),
              },
              "Assignment set. Learners have been told.",
            )
          ) {
            setTitle("");
            setIns("");
            setDue("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Setting it is off because: {problem}</p>}
        <Field label="Title" value={title} onChange={setTitle} max={140} />
        <Field
          label="What learners must do"
          value={ins}
          onChange={setIns}
          area
          rows={5}
          max={8000}
        />
        <Field label="Deadline" type="datetime-local" value={due} onChange={setDue} />
        <Field label="Total marks" type="number" value={marks} onChange={setMarks} />
      </FormCard>
    </div>
  );
}

export function LearnerCompletionPanel() {
  const t = useTeachingCourses();
  const [course, setCourse] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const q = useGet<Rec>(
    course && stu ? Q2.getCoursesCompletionByCourseidStudentid(course, stu.id) : null,
    [course, stu?.id],
  );
  return (
    <div className="space-y-4">
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={t.options}
        none="Choose a course…"
        wide
      />
      <StudentFinder value={stu} onChange={setStu} />
      {course && stu && (
        <Loaded q={q}>
          {(c) => {
            const pct = num(c.percent ?? c.completionPercent ?? c.overall);
            return (
              <div className="space-y-3">
                <Meter value={pct} label={`${stu.name} · ${pct}% complete`} />
                {bool(c.complete ?? c.completed) && <StatusPill status="complete" />}
                <Tally
                  items={Object.entries(c)
                    .filter(([k, v]) => typeof v === "number" && !/percent/i.test(k))
                    .slice(0, 6)
                    .map(([k, v]) => ({
                      k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                      v: v as number,
                    }))}
                />
                <FactList data={rec(c.requirements ?? c.rule)} title="What counts" />
                {asArr<Rec>(c.missing ?? c.outstanding).length > 0 && (
                  <ul className="list-disc pl-5 text-sm">
                    {asArr<Rec>(c.missing ?? c.outstanding).map((m, i) => (
                      <li key={i}>{str(m.title ?? m.name ?? m.label)}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
      {(!course || !stu) && (
        <p className="text-xs text-ink/60">Choose a course and a learner to see their progress.</p>
      )}
    </div>
  );
}

export function ContentLibraryPanel() {
  const [qs, setQs] = useState("");
  const term = qs.trim();
  const q = useGet<unknown>(
    `${Q2.getLibrary}${term.length > 1 ? `?q=${encodeURIComponent(term)}` : ""}`,
    [term],
  );
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-4">
      <Field
        label="Search lessons by title, tag or learning outcome"
        value={qs}
        onChange={setQs}
        hint="Type at least two letters."
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No published lessons match.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((l) => (
                <li
                  key={str(l.id ?? l.lessonId)}
                  className="rounded border border-line bg-white p-3 text-sm"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{str(l.title)}</span>
                    <span className="text-xs">{str(l.courseTitle ?? l.course)}</span>
                  </div>
                  <p className="text-xs text-ink/65">
                    {nice(str(l.contentType))}
                    {asArr<string>(l.tags).length ? ` · ${asArr<string>(l.tags).join(", ")}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function QuickHandInPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(course ? Q2.getAssignmentsCourse(course) : null, [course, n]);
  const [asg, setAsg] = useState("");
  const mine = useGet<Rec>(asg ? Q2.getAssignmentsMySubmission(asg) : null, [asg, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [ai, setAi] = useState(false);
  const rows = rowsOf(list.data);
  const problem = !asg
    ? "Choose the assignment."
    : !text.trim() && !link.trim()
      ? "Write your answer or paste a link."
      : link.trim() && !/^https?:\/\//.test(link.trim())
        ? "A link must start with http:// or https://."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setAsg("");
        }}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={list}>
          {() => (
            <Select
              label="Assignment"
              value={asg}
              onChange={setAsg}
              options={rows.map((a) => ({
                id: str(a.id),
                label: `${str(a.title)} (due ${dayOnly(str(a.dueAt))})`,
              }))}
              none={rows.length ? "Choose…" : "No assignments yet"}
            />
          )}
        </Loaded>
      )}
      {asg && (
        <Section title="What I handed in">
          <Loaded q={mine}>
            {(m) =>
              !m || !str(m.id) ? (
                <Empty>You have not handed this in yet.</Empty>
              ) : (
                <div className="rounded border border-line bg-white p-3 text-sm">
                  <StatusPill status={str(m.status)} /> handed in {stamp(str(m.submittedAt))}
                  {m.score != null && <p>Mark: {num(m.score)}</p>}
                  {str(m.feedback) && <p className="mt-1 whitespace-pre-wrap">{str(m.feedback)}</p>}
                </div>
              )
            }
          </Loaded>
        </Section>
      )}
      <FormCard
        title="Hand in"
        note="Late rules and file rules set by your trainer apply. You get a receipt."
        submit="Hand it in"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              Q2.postAssignmentsSubmit,
              "POST",
              {
                assignmentId: asg,
                textAnswer: text.trim() || undefined,
                fileUrl: link.trim() || undefined,
                aiAssisted: ai,
              },
              "Handed in. Your receipt is in your messages.",
            )
          ) {
            setText("");
            setLink("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Handing in is off because: {problem}</p>}
        <Field label="Your answer" value={text} onChange={setText} area rows={8} max={50000} />
        <Field label="Or a link to your work" value={link} onChange={setLink} max={500} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> I used AI
          help for this work
        </label>
      </FormCard>
    </div>
  );
}

export function GroupChatPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const groups = useGet<unknown>(course ? Q2.getStudyGroupsCourse(course) : null, [course, n]);
  const [open, setOpen] = useState("");
  const posts = useGet<unknown>(open ? Q2.getStudyGroupsPosts(open) : null, [open, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [body, setBody] = useState("");
  const [kind, setKind] = useState("message");
  const gs = rowsOf(groups.data);
  const ps = rowsOf(posts.data);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setOpen("");
        }}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={groups}>
          {() =>
            gs.length === 0 ? (
              <Empty>No study groups in this course yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {gs.map((g) => (
                  <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(g.name)}</span>
                      <span className="flex gap-2">
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              Q2.postStudyGroupsJoin(str(g.id)),
                              "POST",
                              {},
                              "You joined the group.",
                            )
                          }
                        >
                          Join
                        </Go>
                        <Go quiet onClick={() => setOpen(open === str(g.id) ? "" : str(g.id))}>
                          {open === str(g.id) ? "Close chat" : "Open chat"}
                        </Go>
                      </span>
                    </div>
                    {open === str(g.id) && (
                      <div className="mt-2 space-y-2">
                        <Loaded q={posts}>
                          {() =>
                            ps.length === 0 ? (
                              <p className="text-xs">No messages yet.</p>
                            ) : (
                              <ul className="space-y-1 text-xs">
                                {ps.map((p) => (
                                  <li key={str(p.id)} className="rounded bg-paper p-2">
                                    {stamp(str(p.postedAt))}
                                    <br />
                                    {str(p.body)}
                                  </li>
                                ))}
                              </ul>
                            )
                          }
                        </Loaded>
                        <Select
                          label="Post as"
                          value={kind}
                          onChange={setKind}
                          options={[
                            { id: "message", label: "A message" },
                            { id: "note", label: "A note to share" },
                          ]}
                        />
                        <Field
                          label="Write something"
                          value={body}
                          onChange={setBody}
                          area
                          rows={3}
                          max={2000}
                        />
                        <Go
                          busy={act.busy}
                          disabled={!body.trim()}
                          onClick={async () => {
                            if (
                              await act.run(
                                Q2.postStudyGroupsPosts(str(g.id)),
                                "POST",
                                { body: body.trim(), kind },
                                "Posted.",
                              )
                            )
                              setBody("");
                          }}
                        >
                          Post
                        </Go>
                        {!body.trim() && (
                          <p className="text-xs text-ink/60">
                            Posting is off until you write something. You must join before you can
                            post.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
