// A64 QA — organising peer review: who reviews what and by when, the reviewer's own queue, overdue reviews, discussion threads, and a unit's quality summary.
// Real routes (under /registry-qa): POST /reviews, GET /reviews/eligible, POST /reviews/:id/reassign, POST /reviews/:id/withdraw, PUT /reviews/:id/due,
// GET /reviews/mine, GET /subjects/:id/reviews, GET /reviews/overdue, GET /reviews/deadlines, POST /reviews/deadlines/sweep,
// POST|GET /comments, POST /comments/:id/resolve, GET /units/:id/quality, GET /courses/:id/unreviewed-lessons.
import { useState } from "react";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList, useUnitOptions } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import {
  KIND_SPECS,
  SUBJECT_LABEL,
  SubjectPick,
  kindLabel,
  kindOptions,
  rowsOf,
  type KindId,
} from "./qaShared";
import { Q } from "./qaRoutes";

const DAY = 86_400_000;
const dayText = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function AssignReviewPanel() {
  const [n, setN] = useState(0);
  const [kind, setKind] = useState<KindId>("moderation");
  const [subjectType, setSubjectType] = useState(KIND_SPECS.moderation.subjectTypes[0]);
  const [subjectId, setSubjectId] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [due, setDue] = useState("");
  const eligible = useGet<unknown>(
    subjectId
      ? `${Q.getReviewsEligible}?kind=${kind}&subjectType=${subjectType}&subjectId=${encodeURIComponent(subjectId)}`
      : null,
    [kind, subjectType, subjectId],
  );
  const existing = useGet<unknown>(
    subjectId ? `${Q.getSubjectsReviews(subjectId)}?subjectType=${subjectType}` : null,
    [subjectId, subjectType, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const spec = KIND_SPECS[kind];
  const people = rowsOf(eligible.data, "items", "reviewers");
  const rows = rowsOf(existing.data, "items", "reviews");
  const dueProblem =
    due &&
    (new Date(due).getTime() < Date.now()
      ? "A due date cannot be in the past."
      : new Date(due).getTime() - Date.now() > 90 * DAY
        ? "A review cannot be due more than 90 days ahead."
        : "");
  const problem = !subjectId
    ? "Choose what is being reviewed."
    : !reviewer
      ? "Choose a reviewer."
      : dueProblem;
  return (
    <div className="space-y-4">
      <Banner>
        Ask a colleague to review something: a marking guide, a rubric, a lesson, a course, a
        policy. A reviewer cannot review their own work, at most three reviews can be open on one
        thing, and no one can hold more than ten at a time.
      </Banner>
      <FormCard
        title="Ask for a review"
        submit="Ask for the review"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            Q.postReviews,
            "POST",
            {
              kind,
              subjectType,
              subjectId,
              reviewerId: reviewer,
              dueAt: due ? dateTimeLocalToIso(due) : null,
            },
            "Review requested. The reviewer has been told.",
          );
          if (ok) {
            setReviewer("");
            setDue("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <Select
          label="Kind of review"
          value={kind}
          onChange={(v) => {
            const k = v as KindId;
            setKind(k);
            setSubjectType(KIND_SPECS[k].subjectTypes[0]);
            setSubjectId("");
            setReviewer("");
          }}
          options={kindOptions}
        />
        {spec.subjectTypes.length > 1 && (
          <Select
            label="What is being reviewed"
            value={subjectType}
            onChange={(v) => {
              setSubjectType(v);
              setSubjectId("");
              setReviewer("");
            }}
            options={spec.subjectTypes.map((t) => ({ id: t, label: SUBJECT_LABEL[t] ?? t }))}
          />
        )}
        <SubjectPick
          subjectType={subjectType}
          value={subjectId}
          onChange={(v) => {
            setSubjectId(v);
            setReviewer("");
          }}
        />
        {subjectId && (
          <Loaded q={eligible}>
            {() => (
              <Choose1
                label="Reviewer"
                value={reviewer}
                onChange={setReviewer}
                options={people.map((p) => ({
                  id: str(p.id),
                  label: `${str(p.fullName ?? p.name)} (${str(p.role).replace(/_/g, " ").toLowerCase()})${p.openReviews !== undefined ? ` — ${num(p.openReviews)} open` : ""}`,
                }))}
                none={
                  people.length
                    ? "Choose a reviewer…"
                    : "No one is eligible for this kind of review"
                }
                wide
              />
            )}
          </Loaded>
        )}
        <label className="block text-sm font-medium">
          Due (optional, default {dayText(spec.dueDays)} from now)
          <input
            type="datetime-local"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
      </FormCard>
      {subjectId && (
        <Section
          title={`Reviews already on this ${(SUBJECT_LABEL[subjectType] ?? "item").toLowerCase()}`}
        >
          <Loaded q={existing}>
            {() => <ReviewList rows={rows} onChanged={() => setN((x) => x + 1)} />}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function ReviewList({ rows, onChanged }: { rows: Rec[]; onChanged: () => void }) {
  const act = useAction(onChanged);
  const eligibleFor = (r: Rec) =>
    `${Q.getReviewsEligible}?kind=${str(r.kind)}&subjectType=${str(r.subjectType)}&subjectId=${encodeURIComponent(str(r.subjectId))}`;
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"reassign" | "withdraw" | "due">("reassign");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [due, setDue] = useState("");
  const current = rows.find((r) => str(r.id) === open);
  const people = useGet<unknown>(current && mode === "reassign" ? eligibleFor(current) : null, [
    open,
    mode,
  ]);
  const choices = rowsOf(people.data, "items", "reviewers");
  if (rows.length === 0) return <Empty>No reviews yet.</Empty>;
  const dueBad = due && new Date(due).getTime() < Date.now() - 60_000;
  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {rows.map((r) => {
          const id = str(r.id);
          const isOpen = str(r.status) === "assigned";
          return (
            <li key={id} className="rounded border border-line bg-white p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{kindLabel(str(r.kind))}</span>
                <StatusPill status={str(r.status)} />
              </div>
              <p className="text-xs text-ink/60">
                {str(r.reviewerName ?? r.reviewerId).slice(0, 40)}
                {str(r.dueAt) && ` · due ${stamp(str(r.dueAt))}`}
                {str(r.completedAt) && ` · done ${stamp(str(r.completedAt))}`}
              </p>
              {isOpen && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Go
                    quiet
                    onClick={() => {
                      setOpen(id);
                      setMode("reassign");
                      setTo("");
                    }}
                  >
                    Give to someone else
                  </Go>
                  <Go
                    quiet
                    onClick={() => {
                      setOpen(id);
                      setMode("due");
                      setDue("");
                      setReason("");
                    }}
                  >
                    Change the due date
                  </Go>
                  <Go
                    quiet
                    onClick={() => {
                      setOpen(id);
                      setMode("withdraw");
                      setReason("");
                    }}
                  >
                    Withdraw
                  </Go>
                </div>
              )}
              {open === id && (
                <div className="mt-3 space-y-2 border-t border-line pt-3">
                  {mode === "reassign" && (
                    <>
                      <Choose1
                        label="New reviewer"
                        value={to}
                        onChange={setTo}
                        options={choices.map((p) => ({
                          id: str(p.id),
                          label: str(p.fullName ?? p.name),
                        }))}
                        none="Choose…"
                        wide
                      />
                      <Go
                        busy={act.busy}
                        disabled={!to}
                        onClick={async () => {
                          if (
                            await act.run(
                              Q.postReviewsReassign(id),
                              "POST",
                              { reviewerId: to },
                              "Handed to the new reviewer.",
                            )
                          )
                            setOpen("");
                        }}
                      >
                        Hand it over
                      </Go>
                    </>
                  )}
                  {mode === "withdraw" && (
                    <>
                      <Field
                        label="Why is it being withdrawn?"
                        value={reason}
                        onChange={setReason}
                        max={300}
                      />
                      <Go
                        danger
                        busy={act.busy}
                        disabled={reason.trim().length < 3}
                        onClick={async () => {
                          if (
                            await act.run(
                              Q.postReviewsWithdraw(id),
                              "POST",
                              { reason: reason.trim() },
                              "Review withdrawn.",
                            )
                          )
                            setOpen("");
                        }}
                      >
                        Withdraw the review
                      </Go>
                    </>
                  )}
                  {mode === "due" && (
                    <>
                      <label className="block text-sm font-medium">
                        New due date
                        <input
                          type="datetime-local"
                          value={due}
                          onChange={(e) => setDue(e.target.value)}
                          className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                        />
                      </label>
                      <Field
                        label="Reason (optional)"
                        value={reason}
                        onChange={setReason}
                        max={300}
                      />
                      {dueBad && (
                        <p className="text-xs text-red-700">A due date cannot be in the past.</p>
                      )}
                      <Go
                        busy={act.busy}
                        disabled={!due || !!dueBad}
                        onClick={async () => {
                          if (
                            await act.run(
                              Q.putReviewsDue(id),
                              "PUT",
                              { dueAt: dateTimeLocalToIso(due), reason: reason.trim() || null },
                              "Due date changed.",
                            )
                          )
                            setOpen("");
                        }}
                      >
                        Save the date
                      </Go>
                    </>
                  )}
                  <Go quiet onClick={() => setOpen("")}>
                    Cancel
                  </Go>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function MyReviewsPanel({ onOpen }: { onOpen: (r: Rec) => void }) {
  const q = useGet<unknown>(Q.getReviewsMine);
  const rows = rowsOf(q.data, "items", "reviews");
  const overdue = rows.filter(
    (r) =>
      str(r.dueAt) && new Date(str(r.dueAt)).getTime() < Date.now() && str(r.status) === "assigned",
  ).length;
  return (
    <div className="space-y-4">
      <Banner>
        Reviews that were given to you. Open one to see the item and fill in its checklist.
      </Banner>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Open", v: rows.filter((r) => str(r.status) === "assigned").length },
                { k: "Overdue", v: overdue, tone: overdue ? "danger" : "ok" },
                { k: "Finished", v: rows.filter((r) => str(r.status) !== "assigned").length },
              ]}
            />
            {rows.length === 0 ? (
              <Empty>No reviews have been given to you.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{kindLabel(str(r.kind))}</span>
                      <span className="block text-xs text-ink/60">
                        {str(r.subjectTitle ?? r.subjectName) || SUBJECT_LABEL[str(r.subjectType)]}
                        {str(r.dueAt) && ` · due ${stamp(str(r.dueAt))}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={str(r.status)} />
                      {str(r.status) === "assigned" && <Go onClick={() => onOpen(r)}>Open</Go>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

export function DeadlinesPanel() {
  const overdue = useGet<unknown>(Q.getReviewsOverdue);
  const overview = useGet<unknown>(Q.getReviewsDeadlines);
  const sweep = useResult<Rec>();
  const rows = rowsOf(overdue.data, "items", "reviews");
  const o = rec(overview.data);
  return (
    <div className="space-y-4">
      <Banner>
        Reviews that have run past their due date. A review three days late is escalated to the
        person above the reviewer. The sweep does that now instead of waiting for the nightly run.
      </Banner>
      <Loaded q={overview}>
        {() => (
          <Stats>
            <Stat label="Open" value={num(o.open)} />
            <Stat
              label="Due this week"
              value={num(o.dueSoon ?? o.dueThisWeek)}
              tone={num(o.dueSoon ?? o.dueThisWeek) ? "warn" : "ok"}
            />
            <Stat
              label="Overdue"
              value={num(o.overdue ?? rows.length)}
              tone={num(o.overdue ?? rows.length) ? "danger" : "ok"}
            />
            <Stat label="Escalated" value={num(o.escalated)} />
          </Stats>
        )}
      </Loaded>
      <Section title={`Overdue reviews (${rows.length})`}>
        <Loaded q={overdue}>
          {() => (
            <AutoTable
              caption="Overdue"
              rows={rows.map((r) => ({
                Review: kindLabel(str(r.kind)),
                Reviewer: str(r.reviewerName ?? r.reviewerId).slice(0, 30),
                Due: stamp(str(r.dueAt)),
                "Days late": num(r.daysOverdue),
                Escalated: str(r.escalatedAt) ? "Yes" : "No",
              }))}
              empty="Nothing is overdue."
            />
          )}
        </Loaded>
      </Section>
      <Go
        busy={sweep.busy}
        onClick={async () => {
          await sweep.run(Q.postReviewsDeadlinesSweep, "POST");
          overdue.reload();
          overview.reload();
        }}
      >
        Escalate late reviews now
      </Go>
      {sweep.err && <State tone="danger">{sweep.err}</State>}
      {sweep.data && <ResultView data={sweep.data} caption="What the sweep did" />}
    </div>
  );
}

export function DiscussionPanel() {
  const [subjectType, setSubjectType] = useState("lesson");
  const [subjectId, setSubjectId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    subjectId
      ? `${Q.getComments}?subjectType=${subjectType}&subjectId=${encodeURIComponent(subjectId)}`
      : null,
    [subjectType, subjectId, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const threads = rowsOf(q.data, "items", "threads");
  const types = [...new Set(Object.values(KIND_SPECS).flatMap((k) => k.subjectTypes))];
  const send = async () => {
    const ok = await act.run(
      Q.postComments,
      "POST",
      { subjectType, subjectId, reviewId: null, parentId: replyTo || null, body: text.trim() },
      "Comment added.",
    );
    if (ok) {
      setText("");
      setReplyTo("");
    }
  };
  return (
    <div className="space-y-4">
      <Banner>
        Talk about an item with the people reviewing it. A discussion belongs to the item, not to
        one review, so it stays when reviewers change. Mark a thread as settled when the point is
        dealt with.
      </Banner>
      <Select
        label="What are you discussing?"
        value={subjectType}
        onChange={(v) => {
          setSubjectType(v);
          setSubjectId("");
        }}
        options={types.map((t) => ({ id: t, label: SUBJECT_LABEL[t] ?? t }))}
      />
      <SubjectPick subjectType={subjectType} value={subjectId} onChange={setSubjectId} />
      {subjectId && (
        <>
          <Loaded q={q}>
            {() =>
              threads.length === 0 ? (
                <Empty>No comments yet. Start the discussion below.</Empty>
              ) : (
                <ul className="space-y-3">
                  {threads.map((t) => (
                    <li
                      key={str(t.id)}
                      className={`rounded border p-3 text-sm ${bool(t.resolved) ? "border-line bg-sand/50" : "border-navy/30 bg-white"}`}
                    >
                      <p className="text-xs text-ink/60">
                        {str(t.authorName ?? t.authorId).slice(0, 30)} · {stamp(str(t.createdAt))}
                        {bool(t.resolved) && " · settled"}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{str(t.body)}</p>
                      {asArr<Rec>(t.replies).map((r) => (
                        <div key={str(r.id)} className="mt-2 border-l-2 border-line pl-3">
                          <p className="text-xs text-ink/60">
                            {str(r.authorName ?? r.authorId).slice(0, 30)} ·{" "}
                            {stamp(str(r.createdAt))}
                          </p>
                          <p className="whitespace-pre-wrap">{str(r.body)}</p>
                        </div>
                      ))}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          quiet
                          onClick={() => setReplyTo(replyTo === str(t.id) ? "" : str(t.id))}
                        >
                          {replyTo === str(t.id) ? "Cancel reply" : "Reply"}
                        </Go>
                        {!bool(t.resolved) && (
                          <Go
                            quiet
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                Q.postCommentsResolve(str(t.id)),
                                "POST",
                                undefined,
                                "Marked as settled.",
                              )
                            }
                          >
                            Mark as settled
                          </Go>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <FormCard
            title={replyTo ? "Write a reply" : "Start a new comment"}
            submit={replyTo ? "Reply" : "Post"}
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={text.trim().length < 2 || text.length > 4000}
            onSubmit={send}
          >
            <Field label="Your comment" value={text} onChange={setText} area rows={4} max={4000} />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function UnitQualityPanel() {
  const units = useUnitOptions();
  const courses = useCourseList();
  const [unitId, setUnitId] = useState("");
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(unitId ? Q.getUnitsQuality(unitId) : null, [unitId]);
  const lessons = useGet<unknown>(courseId ? Q.getCoursesUnreviewedLessons(courseId) : null, [
    courseId,
  ]);
  const d = rec(q.data);
  const unrev = rowsOf(lessons.data, "items", "lessons");
  const parts = Object.entries(d).filter(([, v]) => typeof v === "number" || typeof v === "string");
  return (
    <div className="space-y-4">
      <Banner>
        A unit’s quality at a glance, and lessons in a course that nobody has reviewed yet.
      </Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={setUnitId}
        options={units.options}
        none={units.busy ? "Loading…" : "Choose a unit…"}
        wide
      />
      {unitId && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              {parts.length > 0 && (
                <Stats>
                  {parts.slice(0, 8).map(([k, v]) => (
                    <Stat
                      key={k}
                      label={k
                        .replace(/([A-Z])/g, " $1")
                        .replace(/_/g, " ")
                        .toLowerCase()}
                      value={String(v)}
                    />
                  ))}
                </Stats>
              )}
              <ResultView data={q.data} caption="Quality details" />
            </div>
          )}
        </Loaded>
      )}
      <Section title="Lessons nobody has reviewed">
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {courseId && (
          <Loaded q={lessons}>
            {() => (
              <AutoTable
                caption="Unreviewed lessons"
                rows={unrev.map((l) => ({
                  Lesson: str(l.title),
                  Module: str(l.moduleTitle),
                  Added: stamp(str(l.createdAt)),
                }))}
                empty="Every lesson has been reviewed."
              />
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}
