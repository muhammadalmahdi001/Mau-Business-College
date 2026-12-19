// A61 QA007, QA030+ — the picture of a unit's quality, open accessibility problems across the institution, the cycle of policy reviews, and discussion on anything under review.
// Real routes (under /registry-qa): GET /units/:id/quality, GET /accessibility/backlog, POST /reviews/:id/accessibility/findings/:index|reverify,
// GET /policies/cycle, GET /policies/:id/history, GET|POST /comments, POST /comments/:id/resolve, GET /courses/:id/unreviewed-lessons.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, asArr, clip, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Select } from "../ui60";
import { Choose1, FactList, rowsIn, tx, useCourseList, useUnitOptions } from "../ui61";
import { QA } from "./QaReviews";

function UnitQuality() {
  const units = useUnitOptions();
  const courses = useCourseList();
  const [unit, setUnit] = useState("");
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(unit ? `${QA}/units/${unit}/quality` : null, [unit]);
  const lessons = useGet<unknown>(course ? `${QA}/courses/${course}/unreviewed-lessons` : null, [
    course,
  ]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="How a unit is doing" note="Reviews, concerns and open problems for one unit.">
        <Choose1 label="Unit" value={unit} onChange={setUnit} options={units.options} wide />
        {unit && (
          <Loaded q={q}>
            {(d) => {
              const o = rec(d);
              const nums = Object.entries(o).filter(([, v]) => typeof v === "number");
              return (
                <div className="space-y-3">
                  {nums.length > 0 && (
                    <FigureRow>
                      {nums.slice(0, 4).map(([k, v]) => (
                        <Figure
                          key={k}
                          label={words(k.replace(/([A-Z])/g, " $1").toLowerCase())}
                          value={String(v)}
                        />
                      ))}
                    </FigureRow>
                  )}
                  <FactList
                    data={Object.fromEntries(
                      Object.entries(o).filter(([, v]) => typeof v !== "number"),
                    )}
                  />
                </div>
              );
            }}
          </Loaded>
        )}
      </Panel>
      <Panel
        title="Lessons nobody has reviewed"
        note="Lessons in a course that have never had a quality review."
      >
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          wide
        />
        {course && (
          <Loaded q={lessons}>
            {(d) => {
              const rows = rowsIn(d, "lessons", "items");
              return rows.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {rows.map((r) => (
                    <li key={idOf(r)}>{tx(r, "title", "name")}</li>
                  ))}
                </ul>
              ) : (
                <Banner tone="ok">Every lesson in this course has been reviewed.</Banner>
              );
            }}
          </Loaded>
        )}
      </Panel>
    </div>
  );
}

function Backlog() {
  const q = useGet<unknown>(`${QA}/accessibility/backlog`);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setNote("");
  });
  const rows = rowsIn(q.data, "findings", "items", "backlog");
  return (
    <Panel
      title="Open accessibility problems"
      note="Problems found in accessibility reviews that are not yet fixed. A major or blocker problem can only be accepted without a fix by quality staff."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No accessibility problems are open."
            tone={(r) =>
              str(r.severity) === "blocker"
                ? "danger"
                : str(r.severity) === "major"
                  ? "warn"
                  : undefined
            }
            title={(r) => tx(r, "item", "title")}
            status={(r) => tx(r, "severity")}
            meta={(r) => [
              { k: "In", v: tx(r, "subjectTitle", "subject") },
              { k: "Found", v: stampOf(r.createdAt) },
              { k: "Detail", v: clip(tx(r, "detail"), 160) },
            ]}
            actions={(r) => (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() =>
                  setOpen(open === `${idOf(r)}:${num(r.index)}` ? "" : `${idOf(r)}:${num(r.index)}`)
                }
              >
                Resolve
              </button>
            )}
            body={(r) =>
              open === `${idOf(r)}:${num(r.index)}` ? (
                <div className="space-y-2 border-t border-line pt-2">
                  <Field label="What was done" value={note} onChange={setNote} max={500} />
                  <div className="flex flex-wrap gap-2">
                    <Go
                      busy={act.busy}
                      disabled={note.trim().length < 5}
                      onClick={() =>
                        act.run(
                          `${QA}/reviews/${str(r.reviewId ?? r.id)}/accessibility/findings/${num(r.index)}`,
                          "POST",
                          { status: "fixed", note: note.trim() },
                          "Marked as fixed.",
                        )
                      }
                    >
                      It is fixed
                    </Go>
                    <Go
                      quiet
                      busy={act.busy}
                      disabled={note.trim().length < 5}
                      onClick={() =>
                        act.run(
                          `${QA}/reviews/${str(r.reviewId ?? r.id)}/accessibility/findings/${num(r.index)}`,
                          "POST",
                          { status: "accepted", note: note.trim() },
                          "Accepted without a fix.",
                        )
                      }
                    >
                      Accept it as it is
                    </Go>
                    <TwoStep
                      label="Check the whole review again"
                      sure="Yes, re-check"
                      onYes={() =>
                        act.run(
                          `${QA}/reviews/${str(r.reviewId ?? r.id)}/accessibility/reverify`,
                          "POST",
                          undefined,
                          "Re-checked.",
                        )
                      }
                    />
                  </div>
                </div>
              ) : null
            }
          />
        )}
      </Loaded>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </Panel>
  );
}

function PolicyCycle() {
  const q = useGet<unknown>(`${QA}/policies/cycle`);
  const [pid, setPid] = useState("");
  const hist = useGet<unknown>(pid ? `${QA}/policies/${pid}/history` : null, [pid]);
  const rows = rowsIn(q.data, "policies", "items", "cycle");
  return (
    <Panel
      title="Policy review cycle"
      note="Which policies are due for review, and how each has been reviewed before."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No policies are in the review cycle."
            title={(r) => tx(r, "title", "name", "policy")}
            status={(r) => tx(r, "status", "state")}
            meta={(r) => [
              { k: "Last reviewed", v: stampOf(r.lastReviewedAt) },
              { k: "Next due", v: stampOf(r.nextDueAt ?? r.dueAt) },
            ]}
            actions={(r) => (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setPid(pid === idOf(r) ? "" : idOf(r))}
              >
                History
              </button>
            )}
            body={(r) =>
              pid === idOf(r) ? (
                <Loaded q={hist}>
                  {(h) => {
                    const hs = rowsIn(h, "history", "items", "reviews");
                    return hs.length ? (
                      <ul className="mt-1 space-y-1 text-sm">
                        {hs.map((x) => (
                          <li key={idOf(x)} className="border border-line p-2">
                            {stampOf(x.decidedAt ?? x.createdAt)} ·{" "}
                            {words(tx(x, "outcome", "status"))}
                            {tx(x, "note") ? ` — ${clip(tx(x, "note"), 140)}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-ink/60">No earlier reviews.</p>
                    );
                  }}
                </Loaded>
              ) : null
            }
          />
        )}
      </Loaded>
    </Panel>
  );
}

function Comments() {
  const [type, setType] = useState("course");
  const courses = useCourseList();
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [reply, setReply] = useState("");
  const q = useGet<unknown>(
    subject ? `${QA}/comments?subjectType=${type}&subjectId=${subject}` : null,
    [type, subject],
  );
  const act = useAction(() => {
    q.reload();
    setText("");
    setReply("");
  });
  const threads = rowsIn(q.data, "threads", "comments", "items");
  return (
    <Panel
      title="Discussion on an item under review"
      note="Comments stay with the item. An unresolved thread stops a review from being approved."
    >
      <Select
        label="About"
        value={type}
        onChange={(v) => {
          setType(v);
          setSubject("");
        }}
        options={[{ id: "course", label: "A course" }]}
      />
      <Choose1
        label="Course"
        value={subject}
        onChange={setSubject}
        options={courses.options}
        wide
      />
      {subject && (
        <>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={threads}
                empty="No comments yet."
                title={(r) => clip(tx(r, "body", "text"), 120)}
                status={(r) => (r.resolvedAt ? "resolved" : "open")}
                meta={(r) => [
                  { k: "By", v: tx(r, "authorName", "author", "email") },
                  { k: "When", v: stampOf(r.createdAt) },
                  { k: "Replies", v: String(asArr(r.replies).length || "") },
                ]}
                body={(r) =>
                  asArr<Rec>(r.replies).length ? (
                    <ul className="mt-1 space-y-1 border-l-2 border-line pl-3 text-sm">
                      {asArr<Rec>(r.replies).map((x) => (
                        <li key={idOf(x)}>{tx(x, "body", "text")}</li>
                      ))}
                    </ul>
                  ) : null
                }
                actions={(r) => (
                  <>
                    {!r.resolvedAt && (
                      <TwoStep
                        label="Mark as resolved"
                        sure="Yes, resolved"
                        onYes={() =>
                          act.run(
                            `${QA}/comments/${idOf(r)}/resolve`,
                            "POST",
                            undefined,
                            "Thread resolved.",
                          )
                        }
                      />
                    )}
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() =>
                        act.run(
                          `${QA}/comments`,
                          "POST",
                          {
                            subjectType: type,
                            subjectId: subject,
                            parentId: idOf(r),
                            body: reply.trim(),
                          },
                          "Reply posted.",
                        )
                      }
                      disabled={reply.trim().length < 2}
                    >
                      Post my reply below
                    </button>
                  </>
                )}
              />
            )}
          </Loaded>
          <Field
            label="Write a comment (or a reply to a thread above)"
            area
            rows={2}
            value={reply || text}
            onChange={(v) => {
              setText(v);
              setReply(v);
            }}
            max={4000}
          />
          <Go
            busy={act.busy}
            disabled={text.trim().length < 2}
            onClick={() =>
              act.run(
                `${QA}/comments`,
                "POST",
                { subjectType: type, subjectId: subject, body: text.trim() },
                "Comment posted.",
              )
            }
          >
            Start a new thread
          </Go>
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

export default function QaQuality() {
  return (
    <div className="space-y-5">
      <UnitQuality />
      <Backlog />
      <div className="grid gap-4 lg:grid-cols-2">
        <PolicyCycle />
        <Comments />
      </div>
    </div>
  );
}
