// A64 MOB — a course as it looks on a small screen: outline, lesson-to-lesson links, resources, quizzes, a quick hand-in, and how heavy the media is.
// Real routes (under /registry-mob43): GET /courses/:id/tree, GET /lessons/:id/neighbours, GET /courses/:id/resources, GET /courses/:id/resource-totals,
// GET /courses/:id/quizzes, GET /quizzes/:id/open, GET /assignments/:id, POST /assignments/:id/submit, PUT /assignments/:id/draft, GET /lessons/:id/media-plan.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { ResultView, Section, Stat, Stats } from "../ui62";
import { M43 } from "./mob43Routes";
import { CoursePicker, listFrom, sizeText } from "./mobShared";

export function OutlinePanel() {
  const [courseId, setCourseId] = useState("");
  const tree = useGet<unknown>(courseId ? M43.getCoursesTree(courseId) : null, [courseId]);
  const [lessonId, setLessonId] = useState("");
  const near = useGet<unknown>(lessonId ? M43.getLessonsNeighbours(lessonId) : null, [lessonId]);
  const plan = useGet<unknown>(lessonId ? M43.getLessonsMediaPlan(lessonId) : null, [lessonId]);
  const modules = listFrom(rec(tree.data).modules ?? tree.data, "modules", "items");
  const n = rec(near.data);
  return (
    <div className="space-y-4">
      <Banner>
        The course outline in one small download, with a lesson’s neighbours so you can move forward
        and back, and a note on how much data its media will use.
      </Banner>
      <CoursePicker
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setLessonId("");
        }}
      />
      {courseId && (
        <Loaded q={tree}>
          {() =>
            modules.length === 0 ? (
              <Empty>This course has no published lessons yet.</Empty>
            ) : (
              <div className="space-y-3">
                {modules.map((m, i) => (
                  <Panel key={i} title={str(m.title, `Module ${i + 1}`)}>
                    <ul className="space-y-1">
                      {asArr<Rec>(m.lessons).map((l) => {
                        const id = str(l.id);
                        return (
                          <li key={id}>
                            <button
                              type="button"
                              aria-pressed={lessonId === id}
                              onClick={() => setLessonId(id)}
                              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded border px-3 text-left text-sm ${lessonId === id ? "border-navy bg-sand" : "border-line bg-white"}`}
                            >
                              <span>{str(l.title)}</span>
                              <span className="text-xs text-ink/60">
                                {bool(l.done ?? l.completed) ? "Done" : str(l.type ?? l.kind)}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                ))}
              </div>
            )
          }
        </Loaded>
      )}
      {lessonId && (
        <Section title="About this lesson">
          <Loaded q={near}>
            {() => (
              <div className="flex flex-wrap gap-2 text-sm">
                {str(rec(n.previous ?? n.prev).id) ? (
                  <Go quiet onClick={() => setLessonId(str(rec(n.previous ?? n.prev).id))}>
                    ← {str(rec(n.previous ?? n.prev).title, "Previous lesson")}
                  </Go>
                ) : (
                  <span className="text-ink/60">This is the first lesson.</span>
                )}
                {str(rec(n.next).id) ? (
                  <Go quiet onClick={() => setLessonId(str(rec(n.next).id))}>
                    {str(rec(n.next).title, "Next lesson")} →
                  </Go>
                ) : (
                  <span className="text-ink/60">This is the last lesson.</span>
                )}
              </div>
            )}
          </Loaded>
          <Loaded q={plan}>{() => <MediaPlan data={plan.data} />}</Loaded>
        </Section>
      )}
    </div>
  );
}

function MediaPlan({ data }: { data: unknown }) {
  const p = rec(data);
  const items = listFrom(p.items ?? p.media ?? p.plan, "items");
  return (
    <div className="space-y-2">
      <Stats>
        <Stat label="Loaded now" value={sizeText(num(p.immediateBytes ?? p.eagerBytes))} />
        <Stat label="Waits until you ask" value={sizeText(num(p.deferredBytes ?? p.lazyBytes))} />
      </Stats>
      {items.length > 0 ? (
        <AutoTable
          caption="Media in this lesson"
          rows={items.map((i) => ({
            Item: str(i.title ?? i.name ?? i.kind),
            When: str(i.load ?? i.strategy ?? (bool(i.deferred) ? "on demand" : "at once")),
            Size: sizeText(num(i.bytes)),
          }))}
        />
      ) : (
        <ResultView data={data} caption="Media plan" />
      )}
    </div>
  );
}

export function ResourcesPanel() {
  const [courseId, setCourseId] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const qs = new URLSearchParams();
  if (search.trim()) qs.set("q", search.trim());
  if (kind) qs.set("kind", kind);
  const totals = useGet<unknown>(courseId ? M43.getCoursesResourceTotals(courseId) : null, [
    courseId,
  ]);
  const list = useGet<unknown>(
    courseId ? `${M43.getCoursesResources(courseId)}?${qs.toString()}` : null,
    [courseId, search, kind],
  );
  const rows = listFrom(list.data, "items", "resources");
  const t = rec(totals.data);
  return (
    <div className="space-y-4">
      <CoursePicker value={courseId} onChange={setCourseId} />
      {courseId && (
        <>
          <Loaded q={totals}>
            {() => (
              <Tally
                items={Object.entries(t)
                  .filter(([, v]) => typeof v === "number")
                  .slice(0, 6)
                  .map(([k, v]) => ({
                    k: k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
                    v: String(v),
                  }))}
              />
            )}
          </Loaded>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Search by name" value={search} onChange={setSearch} />
            <Choose1
              label="Kind"
              value={kind}
              onChange={setKind}
              none="All kinds"
              options={["pdf", "video", "audio", "image", "document", "link"].map((k) => ({
                id: k,
                label: k,
              }))}
            />
          </div>
          <Loaded q={list}>
            {() => (
              <AutoTable
                caption="Course resources"
                rows={rows.map((r) => ({
                  Name: str(r.title ?? r.name),
                  Kind: str(r.kind),
                  Size: r.bytes === undefined ? "" : sizeText(num(r.bytes)),
                  Lesson: str(r.lessonTitle),
                }))}
                empty="No resources match."
              />
            )}
          </Loaded>
        </>
      )}
    </div>
  );
}

export function QuizListPanel() {
  const [courseId, setCourseId] = useState("");
  const [quizId, setQuizId] = useState("");
  const list = useGet<unknown>(courseId ? M43.getCoursesQuizzes(courseId) : null, [courseId]);
  const open = useGet<unknown>(quizId ? M43.getQuizzesOpen(quizId) : null, [quizId]);
  const rows = listFrom(list.data, "items", "quizzes");
  const o = rec(open.data);
  return (
    <div className="space-y-4">
      <Banner>
        Quizzes you can take on a phone. “Check whether it can open” asks the server if the quiz is
        available to you right now, before you start the timer.
      </Banner>
      <CoursePicker
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setQuizId("");
        }}
      />
      {courseId && (
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No quizzes in this course.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(r.title)}</span>
                      {str(r.closesAt ?? r.dueAt) && (
                        <span className="ml-2 text-xs text-ink/60">
                          closes {stamp(str(r.closesAt ?? r.dueAt))}
                        </span>
                      )}
                    </span>
                    <Go quiet onClick={() => setQuizId(str(r.id))}>
                      Check whether it can open
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      {quizId && (
        <Loaded q={open}>
          {() => (
            <State tone={o.canOpen === false || o.open === false ? "warn" : "ok"}>
              {str(o.message ?? o.reason) ||
                (o.canOpen === false || o.open === false
                  ? "This quiz is not open to you right now."
                  : "This quiz is open. Start it from the quiz page.")}
            </State>
          )}
        </Loaded>
      )}
    </div>
  );
}

function newKey() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return `web-${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function QuickSubmitPanel() {
  const [id, setId] = useState("");
  const [courseId, setCourseId] = useState("");
  const courseAssignments = useGet<unknown>(courseId ? `/assignments/course/${courseId}` : null, [
    courseId,
  ]);
  const detail = useGet<unknown>(id ? M43.getAssignments(id) : null, [id]);
  const [text, setText] = useState("");
  const [key, setKey] = useState(newKey);
  const act = useAction();
  const draft = useAction();
  const options = asArr<Rec>(courseAssignments.data).map((a) => ({
    id: str(a.id),
    label: str(a.title),
  }));
  const d = rec(detail.data);
  useEffect(() => {
    setText(str(rec(d.draft).text ?? d.draftText));
  }, [d.id, d.draftText, d.draft]);
  const problem = !id
    ? "Choose the assignment."
    : !text.trim()
      ? "Write your answer."
      : text.length > 50000
        ? "The answer is over 50,000 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        A fast way to hand in a written answer from a phone. Your draft is saved on the server as
        you go. The hand-in carries a one-time key, so pressing the button twice on a weak signal
        can never hand in twice.
      </Banner>
      <CoursePicker
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setId("");
        }}
      />
      {courseId && (
        <Choose1
          label="Assignment"
          value={id}
          onChange={setId}
          options={options}
          none="Choose an assignment…"
          wide
        />
      )}
      {id && (
        <Loaded q={detail}>
          {() => (
            <div className="space-y-4">
              <Panel title={str(d.title, "Assignment")}>
                <div className="flex flex-wrap gap-3 text-sm">
                  <StatusPill status={str(d.status ?? rec(d.window).state)} />
                  {str(d.dueAt) && <span>Due {stamp(str(d.dueAt))}</span>}
                  {num(d.totalMarks) > 0 && <span>Out of {num(d.totalMarks)}</span>}
                </div>
                {str(d.description ?? d.instructions) && (
                  <p className="whitespace-pre-wrap text-sm">
                    {str(d.description ?? d.instructions)}
                  </p>
                )}
              </Panel>
              <FormCard
                title="Your answer"
                submit="Hand in"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={!!problem}
                onSubmit={async () => {
                  if (!(await confirmAction("Hand this in now?"))) return;
                  const ok = await act.run(
                    M43.postAssignmentsSubmit(id),
                    "POST",
                    { clientKey: key, text },
                    "Handed in.",
                  );
                  if (ok) setKey(newKey());
                }}
              >
                {problem && (
                  <p className="text-xs text-ink/60">Hand-in is off because: {problem}</p>
                )}
                <Field
                  label="Written answer"
                  value={text}
                  onChange={setText}
                  area
                  rows={10}
                  max={50000}
                />
                <Go
                  quiet
                  busy={draft.busy}
                  disabled={!text.trim()}
                  onClick={() =>
                    void draft.run(M43.putAssignmentsDraft(id), "PUT", { text }, "Draft saved.")
                  }
                >
                  Save as a draft
                </Go>
                {draft.msg && (
                  <p role="status" className="text-sm text-green-800">
                    {draft.msg}
                  </p>
                )}
                {draft.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {draft.err}
                  </p>
                )}
              </FormCard>
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
