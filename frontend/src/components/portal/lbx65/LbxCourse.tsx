// A65 LBX — Course extras. Real routes: GET /lms-extras/courses/:courseId/categories, GET /lms-extras/forums/search, GET /forums/course/:courseId,
// POST /lms-extras/forums/:forumId/subscribe, GET /lms-extras/forums/subscriptions, GET /lms-extras/gradebook/:courseId (class list),
// GET /lms-extras/gradebook/:courseId/student/:studentUserId, GET /lms-extras/gradebook/:courseId/me, GET /lms-extras/gradebook/compare/mine,
// GET|DELETE /lms-extras/templates[/:tid].
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { AutoTable, Choose1, FactList, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { LX } from "./lms-extrasRoutes";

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

export function CourseTopicsPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(course ? LX.getCoursesCategories(course) : null, [course]);
  const d = rec(q.data);
  const cats = rowsOf(d.categories),
    tags = rowsOf(d.tags);
  return (
    <div className="space-y-3">
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={q}>
          {() => (
            <div className="grid gap-4 md:grid-cols-2">
              <Section title="Lesson categories">
                {cats.length === 0 ? (
                  <Empty>No lessons are categorised.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {cats.map((c) => (
                      <li
                        key={str(c.name)}
                        className="flex justify-between rounded border border-line bg-white p-2"
                      >
                        <span>{str(c.name)}</span>
                        <span className="text-ink/60">{num(c.count)} lessons</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <Section title="Tags">
                {tags.length === 0 ? (
                  <Empty>No tags are used.</Empty>
                ) : (
                  <ul className="flex flex-wrap gap-2 text-xs">
                    {tags.map((t) => (
                      <li key={str(t.name)} className="rounded-full bg-cream px-3 py-1">
                        {str(t.name)} · {num(t.count)}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function ForumFollowPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const [word, setWord] = useState("");
  const forums = useGet<unknown>(course ? `/forums/course/${course}` : null, [course, n]);
  const subs = useGet<unknown>(LX.getForumsSubscriptions, [n]);
  const term = word.trim();
  const found = useGet<unknown>(
    course && term.length >= 2
      ? `${LX.getForumsSearch}?courseId=${course}&q=${encodeURIComponent(term)}`
      : null,
    [course, term],
  );
  const act = useAction(() => setN((x) => x + 1));
  const followed = new Set(asArr<unknown>(subs.data).map(String));
  const fs = rowsOf(forums.data);
  const posts = rowsOf(rec(found.data).posts);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <>
          <Section title="Forums">
            <Loaded q={forums}>
              {() =>
                fs.length === 0 ? (
                  <Empty>This course has no forum.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {fs.map((f) => {
                      const on = followed.has(str(f.id)) || f.subscribed === true;
                      return (
                        <li
                          key={str(f.id)}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                        >
                          <span>
                            {str(f.title)}{" "}
                            <span className="text-xs text-ink/60">
                              {rowsOf(f.posts).length} posts
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            {on && <StatusPill status="Following" />}
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  LX.postForumsSubscribe(str(f.id)),
                                  "POST",
                                  { subscribe: !on },
                                  on
                                    ? "You will no longer be told about new posts."
                                    : "You will be told about new posts.",
                                )
                              }
                            >
                              {on ? "Stop following" : "Follow"}
                            </Go>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <Section title="Search the forums">
            <Field
              label="Words to look for"
              value={word}
              onChange={setWord}
              hint="At least 2 letters."
            />
            {term.length >= 2 && (
              <Loaded q={found}>
                {() =>
                  posts.length === 0 ? (
                    <Empty>No post mentions “{term}”.</Empty>
                  ) : (
                    <ul className="mt-2 space-y-1 text-sm">
                      {posts.map((p) => (
                        <li key={str(p.id)} className="rounded border border-line bg-white p-2">
                          <div className="text-xs text-ink/60">
                            {str(p.forumTitle)} · {stamp(str(p.createdAt))}
                          </div>
                          {str(p.body)}
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Loaded>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

export function StudentGradebookPanel({ own }: { own?: boolean }) {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [stu, setStu] = useState("");
  const book = useGet<unknown>(course && !own ? LX.getGradebook(course) : null, [course, own]);
  const mine = useGet<unknown>(course && own ? LX.getGradebookMe(course) : null, [course, own]);
  const one = useGet<unknown>(course && stu && !own ? LX.getGradebookStudent(course, stu) : null, [
    course,
    stu,
  ]);
  const roster = rowsOf(rec(book.data).rows ?? rec(book.data).students);
  const show = own ? mine : one;
  const d = rec(show.data);
  return (
    <div className="space-y-3">
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setStu("");
        }}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && !own && (
        <Loaded q={book}>
          {() =>
            roster.length === 0 ? (
              <Empty>Nobody is enrolled in this course.</Empty>
            ) : (
              <Choose1
                label="Learner"
                value={stu}
                onChange={setStu}
                options={roster.map((r) => ({
                  id: str(r.studentUserId),
                  label: `${str(r.fullName)} (${str(r.studentNumber)})`,
                }))}
                none="Choose a learner…"
                wide
              />
            )
          }
        </Loaded>
      )}
      {(own ? course : course && stu) && (
        <Loaded q={show}>
          {() => (
            <div className="space-y-3">
              {!own && (
                <Banner>
                  {str(rec(d.student).fullName)} · {str(rec(d.student).studentNumber)}
                </Banner>
              )}
              <Tally
                items={[
                  { k: "Overall", v: d.overall == null ? "Not yet" : `${num(d.overall)}%` },
                  { k: "Missing", v: num(d.missing) },
                  { k: "Awaiting marks", v: num(d.awaiting) },
                  ...(d.passMark != null ? [{ k: "Pass mark", v: `${num(d.passMark)}%` }] : []),
                ]}
              />
              {rowsOf(d.items).length > 0 && (
                <AutoTable rows={rowsOf(d.items)} caption="Graded items" skip={["id"]} />
              )}
              {rowsOf(d.trend).length > 0 && <AutoTable rows={rowsOf(d.trend)} caption="Trend" />}
              {!Array.isArray(d.cells) && d.cells != null && (
                <FactList data={d.cells} title="Marks" />
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function CourseComparePanel() {
  const q = useGet<unknown>(LX.getGradebookCompareMine);
  const rows = rowsOf(q.data, "courses", "rows");
  return (
    <Loaded q={q}>
      {() =>
        rows.length === 0 ? (
          <Empty>You do not teach any course that can be compared yet.</Empty>
        ) : (
          <div className="space-y-2">
            <Banner>
              Your own courses side by side, so you can see where learners need more help.
            </Banner>
            <AutoTable rows={rows} caption="Courses you teach" skip={["courseId", "id"]} />
          </div>
        )
      }
    </Loaded>
  );
}

export function TemplateCleanupPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(LX.getTemplates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No lesson template has been saved.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {rows.map((t) => (
                <li key={str(t.id)} className="rounded border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(t.name)} {t.shared === true && <StatusPill status="Shared" />}
                    </span>
                    <TwoStep
                      label="Delete template"
                      sure="Yes, delete it"
                      danger
                      onYes={() =>
                        void act.run(
                          LX.deleteTemplates(str(t.id)),
                          "DELETE",
                          undefined,
                          "Template deleted.",
                        )
                      }
                    />
                  </div>
                  <p className="text-xs text-ink/60">
                    {nice(str(t.contentType))} · {stamp(str(t.createdAt))}
                  </p>
                  {str(t.description) && <p className="text-xs">{str(t.description)}</p>}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <p className="text-xs text-ink/60">
        You can delete templates you made. Shared templates made by others stay unless you are a
        super administrator.
      </p>
    </div>
  );
}
