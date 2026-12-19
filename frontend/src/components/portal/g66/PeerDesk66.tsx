// A66 — Peer review threads. Real routes called here:
//   GET   /peer-review/assigned/:assignmentId     the work a student was given to review (names hidden)
//   GET   /peer-review/submission/:submissionId   every review written on one piece of work
//   PATCH /peer-review/:id                        change a review you wrote (comment and optional score)
//   GET   /assignments/course/:courseId           assignments of a course (to pick one)
//   GET   /assignments/:id/submissions            who submitted (staff), to open a thread
//   GET   /me/courses                             the student's courses
//   GET   /trainer-self/course-options            the trainer's courses and assignments
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Field, useMyCourseOptions } from "../ui56";
import { Banner, PageHeader, bool, num, str, type Rec } from "../ui57";
import { AssignmentPick, Go, ItemList, Panel, useTeachingCourses } from "../ui59";
import { Select } from "../ui60";
import { Strip, newestFirst, nameFrom, rowsFrom, toNumber } from "./kit66";

const PEER = "/peer-review";
const ASSIGN = "/assignments";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

function ReviewCard({ r, mineOnly, onSaved }: { r: Rec; mineOnly: boolean; onSaved: () => void }) {
  const [comment, setComment] = useState(str(r.comment));
  const [score, setScore] = useState(
    r.score === null || r.score === undefined ? "" : String(r.score),
  );
  const [edit, setEdit] = useState(false);
  const act = useAction(() => {
    setEdit(false);
    onSaved();
  });
  const n = toNumber(score);
  const why = !comment.trim()
    ? "Write a comment for your peer."
    : n !== null && (n < 0 || n > 100)
      ? "A score is between 0 and 100."
      : "";
  const save = () =>
    act.run(
      `${PEER}/${str(r.id)}`,
      "PATCH",
      { comment: comment.trim(), score: n },
      "Review updated.",
    );
  return (
    <li
      className={`border p-3 text-sm ${bool(r.hidden) ? "border-red-300 bg-red-50/40" : "border-line bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">
          {nameFrom(r, "reviewerName", "reviewer") || (mineOnly ? "Your review" : "A reviewer")}
        </p>
        <span className="text-xs text-ink/60">{when(str(r.createdAt))}</span>
      </div>
      {!edit ? (
        <>
          <p className="mt-1 whitespace-pre-wrap">{str(r.comment) || "No comment."}</p>
          <p className="mt-1 text-xs text-ink/60">
            {r.score === null || r.score === undefined
              ? "No score given"
              : `Score ${num(r.score)} out of 100`}
            {bool(r.hidden) ? " · hidden by a moderator" : ""}
            {bool(r.flagged) ? " · reported" : ""}
          </p>
          {mineOnly && str(r.id) && (
            <div className="mt-2">
              <Go quiet onClick={() => setEdit(true)}>
                Edit my review
              </Go>
            </div>
          )}
        </>
      ) : (
        <form
          className="mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Comment" value={comment} onChange={setComment} area rows={4} required />
          <Field
            label="Score (optional, 0 to 100)"
            value={score}
            onChange={setScore}
            type="number"
          />
          {why && <p className="text-xs text-ink/60">Save is off: {why}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Go type="submit" busy={act.busy} disabled={!!why}>
              Save review
            </Go>
            <Go quiet onClick={() => setEdit(false)}>
              Cancel
            </Go>
            {act.err && (
              <span role="alert" className="text-sm text-red-700">
                {act.err}
              </span>
            )}
          </div>
        </form>
      )}
    </li>
  );
}

/** Every review written on one submission. Staff see all; a reviewer or author sees what the server allows. */
export function ThreadView({
  submissionId,
  mineOnly,
}: {
  submissionId: string;
  mineOnly: boolean;
}) {
  const q = useGet<unknown>(`${PEER}/submission/${submissionId}`);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "reviews", "items"), "createdAt"),
    [q.data],
  );
  const scored = rows.filter((r) => r.score !== null && r.score !== undefined);
  const avg = scored.length
    ? Math.round((scored.reduce((n, r) => n + num(r.score), 0) / scored.length) * 10) / 10
    : null;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Strip
            items={[
              { k: "Reviews", v: rows.length },
              { k: "With a score", v: scored.length },
              { k: "Average score", v: avg === null ? "—" : `${avg}` },
              {
                k: "Reported or hidden",
                v: rows.filter((r) => bool(r.hidden) || bool(r.flagged)).length,
                tone: rows.some((r) => bool(r.hidden) || bool(r.flagged)) ? "warn" : "neutral",
              },
            ]}
          />
          {rows.length === 0 ? (
            <p className="text-sm text-ink/60">No one has reviewed this work yet.</p>
          ) : (
            <ul className="space-y-2" aria-label="Reviews">
              {rows.map((r, i) => (
                <ReviewCard
                  key={str(r.id) || String(i)}
                  r={r}
                  mineOnly={mineOnly}
                  onSaved={q.reload}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </Loaded>
  );
}

function StudentFlow() {
  const courses = useMyCourseOptions();
  const [courseId, setCourseId] = useState("");
  const list = useGet<unknown>(courseId ? `${ASSIGN}/course/${courseId}` : null);
  const [assignmentId, setAssignmentId] = useState("");
  const given = useGet<unknown>(assignmentId ? `${PEER}/assigned/${assignmentId}` : null);
  const [open, setOpen] = useState("");
  const assignments = useMemo(() => rowsFrom(list.data, "assignments", "items"), [list.data]);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setAssignmentId("");
            setOpen("");
          }}
          none="Choose a course…"
          options={courses.options}
        />
        <Select
          label="Assignment"
          value={assignmentId}
          onChange={(v) => {
            setAssignmentId(v);
            setOpen("");
          }}
          none={courseId ? "Choose an assignment…" : "Choose a course first"}
          options={assignments.map((a) => ({
            id: str(a.id),
            label: nameFrom(a, "title") || "Assignment",
          }))}
        />
      </div>
      {assignmentId && (
        <Loaded q={given}>
          {(d) => {
            const g = rec0(d);
            const items = rowsFrom(g.items);
            if (g.enabled === false)
              return (
                <Banner tone="neutral" title="Peer review is off for this assignment">
                  Your trainer has not turned it on.
                </Banner>
              );
            if (g.open === false)
              return (
                <Banner tone="warn" title="Not open yet">
                  {g.opensAt
                    ? `Peer review opens ${when(str(g.opensAt))}.`
                    : "Peer review opens after the due date."}
                </Banner>
              );
            return (
              <Panel
                title={nameFrom(g, "title") || "Work to review"}
                note="Authors are hidden. Open a piece of work to change a review you already wrote."
              >
                <ItemList
                  rows={items}
                  empty="You have no work to review for this assignment."
                  title={(r) =>
                    nameFrom(r, "label", "alias", "title") || `Work ${items.indexOf(r) + 1}`
                  }
                  status={(r) => (r.myReview ? "reviewed" : "to_review")}
                  meta={(r) => [
                    { k: "Files", v: String(rowsFrom(r.files).length) },
                    {
                      k: "My score",
                      v:
                        rec0(r.myReview).score === null || rec0(r.myReview).score === undefined
                          ? ""
                          : String(num(rec0(r.myReview).score)),
                    },
                  ]}
                  actions={(r) =>
                    r.myReview && str(r.submissionId) ? (
                      <Go
                        quiet
                        onClick={() =>
                          setOpen(open === str(r.submissionId) ? "" : str(r.submissionId))
                        }
                      >
                        {open === str(r.submissionId) ? "Hide my review" : "See or edit my review"}
                      </Go>
                    ) : null
                  }
                />
              </Panel>
            );
          }}
        </Loaded>
      )}
      {open && <ThreadView submissionId={open} mineOnly />}
    </div>
  );
}

function StaffFlow() {
  const t = useTeachingCourses();
  const [courseId, setCourseId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const subs = useGet<unknown>(assignmentId ? `${ASSIGN}/${assignmentId}/submissions` : null);
  const [open, setOpen] = useState("");
  const rows = useMemo(
    () =>
      rowsFrom(rec0(subs.data).rows ?? subs.data, "rows", "items").filter((r) =>
        str(r.submissionId),
      ),
    [subs.data],
  );
  return (
    <div className="space-y-4">
      <AssignmentPick
        courses={t.courses}
        courseId={courseId}
        setCourseId={setCourseId}
        assignmentId={assignmentId}
        setAssignmentId={(v) => {
          setAssignmentId(v);
          setOpen("");
        }}
      />
      {assignmentId && (
        <Loaded q={subs}>
          {() => (
            <Panel title="Submitted work" note="Open one to read every peer review written on it.">
              <ItemList
                rows={rows}
                empty="No one has submitted work for this assignment yet."
                title={(r) => nameFrom(r, "fullName") || "Student"}
                status={(r) => str(r.status)}
                meta={(r) => [
                  { k: "Number", v: str(r.studentNumber) },
                  { k: "Submitted", v: when(str(r.submittedAt)) },
                  {
                    k: "Score",
                    v: r.score === null || r.score === undefined ? "" : String(num(r.score)),
                  },
                ]}
                actions={(r) => (
                  <Go
                    quiet
                    onClick={() => setOpen(open === str(r.submissionId) ? "" : str(r.submissionId))}
                  >
                    {open === str(r.submissionId) ? "Hide reviews" : "Read peer reviews"}
                  </Go>
                )}
              />
            </Panel>
          )}
        </Loaded>
      )}
      {open && <ThreadView submissionId={open} mineOnly={false} />}
    </div>
  );
}

export function StudentPeerDesk66() {
  const [tab, setTab] = useState("mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My peer reviews"
        intro="Check the reviews you wrote and change them while the window is open."
      />
      <Tabs
        label="Peer review sections"
        value={tab}
        onChange={setTab}
        tabs={[{ id: "mine", label: "Reviews I wrote" }]}
      />
      <TabPanel id={tab}>
        <StudentFlow />
      </TabPanel>
    </div>
  );
}

export function TrainerPeerDesk66() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Peer review threads"
        intro="Read what learners wrote about each other's work before you grade."
      />
      <StaffFlow />
    </div>
  );
}
