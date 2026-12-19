// A65 PTH — Learner side of paths. Real routes (under /registry-path42): GET /courses/:id/lesson-sequence, GET|POST /paths/:id/diagnostic, GET /paths/:id/rpl, GET /paths/:id/access-options.
// Paths come from GET /learning-paths/mine; courses from GET /courses.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { AutoTable, Choose1, FactList, useCourseList } from "../ui61";
import { P5 } from "./pthRoutes";
import { Status } from "./PthStaff";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function LessonOrderPanel() {
  const c = useCourseList();
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(course ? P5.getCoursesLessonSequence(course) : null, [course]);
  const rows = rowsOf(q.data, "lessons", "items");
  return (
    <div className="space-y-3">
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={c.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>
                {str(rec(q.data).message) ||
                  "This course has no lesson order rule, so you can open lessons in any order."}
              </Empty>
            ) : (
              <ol className="space-y-1 text-sm">
                {rows.map((l, i) => (
                  <li
                    key={str(l.id, String(i))}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {i + 1}. {str(l.title)}
                    </span>
                    <span
                      className={
                        l.locked || l.unlocked === false
                          ? "text-xs text-ink/60"
                          : "text-xs text-green-800"
                      }
                    >
                      {l.locked || l.unlocked === false
                        ? `Locked${str(l.reason) ? `: ${str(l.reason)}` : ""}`
                        : l.completed || l.done
                          ? "Done"
                          : "Open"}
                    </span>
                  </li>
                ))}
              </ol>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function PathAssistPanel() {
  const paths = useGet<unknown>("/learning-paths/mine");
  const list = rowsOf(paths.data, "items", "paths");
  const [path, setPath] = useState("");
  const diag = useGet<unknown>(path ? P5.getPathsDiagnostic(path) : null, [path]);
  const rpl = useGet<unknown>(path ? P5.getPathsRpl(path) : null, [path]);
  const acc = useGet<unknown>(path ? P5.getPathsAccessOptions(path) : null, [path]);
  const act = useAction();
  const [ans, setAns] = useState<Record<string, number>>({});
  const [result, setResult] = useState<unknown>(null);
  const qs = rowsOf(rec(diag.data).questions);
  const missing = qs.filter((q) => ans[str(q.id)] == null).length;
  return (
    <div className="space-y-4">
      <Loaded q={paths}>
        {() =>
          list.length === 0 ? (
            <Empty>You are not on a learning path yet.</Empty>
          ) : (
            <Choose1
              label="Your learning path"
              value={path}
              onChange={(v) => {
                setPath(v);
                setAns({});
                setResult(null);
              }}
              options={list.map((p) => ({ id: str(p.id), label: str(p.title) }))}
              none="Choose a path…"
              wide
            />
          )
        }
      </Loaded>
      {path && (
        <>
          <section className="space-y-2">
            <h3 className="font-medium">Help your path gives you</h3>
            <Loaded q={acc}>{() => <FactList data={acc.data} />}</Loaded>
          </section>
          <section className="space-y-2">
            <h3 className="font-medium">Learning you already have</h3>
            <Loaded q={rpl}>
              {() =>
                Array.isArray(rpl.data) ? (
                  rpl.data.length ? (
                    <AutoTable rows={rpl.data as Rec[]} caption="Recognised prior learning" />
                  ) : (
                    <Empty>Nothing recognised yet.</Empty>
                  )
                ) : (
                  <FactList data={rpl.data} />
                )
              }
            </Loaded>
          </section>
          <section className="space-y-2">
            <h3 className="font-medium">Check what you already know</h3>
            <Status act={act} />
            <Banner>
              You can take this once a day. Units you clearly know may be skipped after a staff
              member confirms.
            </Banner>
            <Loaded q={diag}>
              {() =>
                qs.length === 0 ? (
                  <Empty>This path has no check.</Empty>
                ) : (
                  <div className="space-y-3">
                    {qs.map((q, i) => (
                      <fieldset key={str(q.id)} className="rounded border border-line bg-white p-3">
                        <legend className="text-sm font-medium">
                          {i + 1}. {str(q.prompt)}
                        </legend>
                        {asArr<string>(q.options).map((o, k) => (
                          <label key={k} className="flex min-h-[44px] items-center gap-2 text-sm">
                            <input
                              type="radio"
                              name={`d-${str(q.id)}`}
                              checked={ans[str(q.id)] === k}
                              onChange={() => setAns({ ...ans, [str(q.id)]: k })}
                            />{" "}
                            {o}
                          </label>
                        ))}
                      </fieldset>
                    ))}
                    {missing > 0 && (
                      <p className="text-xs text-ink/60">
                        Sending is off until you answer {missing} more question
                        {missing === 1 ? "" : "s"}.
                      </p>
                    )}
                    <Go
                      busy={act.busy}
                      disabled={missing > 0}
                      onClick={async () => {
                        const r = await act.run(
                          P5.postPathsDiagnostic(path),
                          "POST",
                          { answers: ans },
                          "Your answers were marked.",
                        );
                        if (r) setResult(r);
                      }}
                    >
                      Send my answers
                    </Go>
                  </div>
                )
              }
            </Loaded>
            {result != null && typeof result === "object" && (
              <>
                <Meter
                  value={num(rec(result).overallPct ?? rec(result).scorePct)}
                  label="Your score"
                />
                <FactList data={result} skip={["id"]} title="Your result" />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
