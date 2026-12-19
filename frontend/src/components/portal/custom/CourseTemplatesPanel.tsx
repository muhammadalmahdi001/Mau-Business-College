// A60 EXTN011 — course templates: lay out modules and lessons and the assessment weights once, save it, and apply it to an empty course in one step.
// Real routes (under /registry-extn44): GET|POST /course-templates, POST /course-templates/:id/apply, DELETE /course-templates/:id.
// Applying works on courses with no modules; the server refuses otherwise.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, TwoStep } from "../ui56";
import { Field } from "../ui56";
import { Banner, Segmented, asArr, num, type Rec } from "../ui57";
import { Pick } from "../ui52";
import { Go, ItemList, idOf, pick } from "../ui59";
import { Aside, Block, FormCard, listIn } from "../ui60";

const B = "/registry-extn44";
const LESSON_TYPES = [
  { id: "reading", label: "Reading" },
  { id: "video", label: "Video" },
  { id: "quiz", label: "Quiz" },
  { id: "practical", label: "Practical" },
  { id: "discussion", label: "Discussion" },
];
const ASSESS_KINDS = [
  { id: "quiz", label: "Quiz" },
  { id: "assignment", label: "Assignment" },
  { id: "exam", label: "Exam" },
  { id: "practical", label: "Practical" },
];
type Mod = { title: string; lessons: { title: string; type: string }[] };
type Ass = { title: string; kind: string; weight: string };

export default function CourseTemplatesPanel({
  source = "trainer",
}: {
  source?: "admin" | "trainer";
}) {
  const q = useGet<unknown>(`${B}/course-templates`);
  const courses = useGet<unknown>(
    source === "admin" ? "/courses?state=active" : "/trainer-self/course-options",
  );
  const act = useAction(q.reload);
  const [name, setName] = useState("");
  const [mods, setMods] = useState<Mod[]>([
    { title: "Module 1", lessons: [{ title: "", type: "reading" }] },
  ]);
  const [ass, setAss] = useState<Ass[]>([]);
  const [applyTo, setApplyTo] = useState<Record<string, string>>({});
  const [view, setView] = useState<"build" | "list">("list");
  const rows = listIn(q.data);
  const courseOpts = useMemo(
    () =>
      asArr<Rec>(courses.data, "items", "courses").map((c) => ({
        id: idOf(c),
        label: pick(c, "title"),
      })),
    [courses.data],
  );
  const weight = ass.reduce((s, a) => s + (Number(a.weight) || 0), 0);
  const problems: string[] = [];
  if (name.trim().length < 3) problems.push("Name the template.");
  mods.forEach((m, i) => {
    if (!m.title.trim()) problems.push(`Module ${i + 1} needs a title.`);
    if (!m.lessons.length) problems.push(`Module ${i + 1} needs at least one lesson.`);
    m.lessons.forEach((l, j) => {
      if (!l.title.trim()) problems.push(`Module ${i + 1}, lesson ${j + 1} needs a title.`);
    });
  });
  if (ass.length && Math.abs(weight - 100) > 0.01)
    problems.push(`Assessment weights add up to ${weight}, not 100.`);
  const setMod = (i: number, f: (m: Mod) => Mod) =>
    setMods(mods.map((m, k) => (k === i ? f(m) : m)));
  const lessons = mods.reduce((s, m) => s + m.lessons.length, 0);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Templates" value={rows.length} />
        <Figure label="Modules in the draft" value={mods.length} />
        <Figure label="Lessons in the draft" value={lessons} />
      </FigureRow>
      <Segmented
        name="Templates or builder"
        value={view}
        onChange={setView}
        options={[
          { id: "list", label: "Templates", count: rows.length },
          { id: "build", label: "Build a template" },
        ]}
      />
      {view === "list" ? (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Aside>
                Applying a template creates its modules and lessons in a course that has none yet.
                It never changes a course that already has content.
              </Aside>
              <ItemList
                rows={rows}
                empty="No templates yet. Build one."
                title={(r) => pick(r, "name")}
                meta={(r) => [
                  { k: "Modules", v: num(r.modules) },
                  { k: "Lessons", v: num(r.lessons) },
                  { k: "Assessments", v: num(r.assessments) },
                  { k: "Version", v: num(r.version, 1) },
                ]}
                body={(r) => (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[14rem] flex-1">
                      <Pick
                        label="Apply to"
                        value={applyTo[idOf(r)] ?? ""}
                        onChange={(v) => setApplyTo({ ...applyTo, [idOf(r)]: v })}
                        options={courseOpts}
                        none="Choose an empty course…"
                      />
                    </div>
                    <Go
                      disabled={!applyTo[idOf(r)]}
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/course-templates/${encodeURIComponent(idOf(r))}/apply`,
                          "POST",
                          { courseId: applyTo[idOf(r)] },
                          "Template applied to the course.",
                        )
                      }
                    >
                      Apply
                    </Go>
                  </div>
                )}
                actions={(r) => (
                  <TwoStep
                    label="Retire"
                    danger
                    sure="Yes, retire"
                    onYes={() =>
                      act.run(
                        `${B}/course-templates/${encodeURIComponent(idOf(r))}`,
                        "DELETE",
                        undefined,
                        "Template retired.",
                      )
                    }
                  />
                )}
              />
              <Notice msg={act.msg} err={act.err} />
            </div>
          )}
        </Loaded>
      ) : (
        <FormCard
          title="Build a course template"
          submit="Save template"
          busy={act.busy}
          disabled={problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/course-templates`,
              "POST",
              {
                name: name.trim(),
                body: {
                  modules: mods.map((m) => ({
                    title: m.title.trim(),
                    lessons: m.lessons.map((l) => ({ title: l.title.trim(), type: l.type })),
                  })),
                  assessments: ass.map((a) => ({
                    title: a.title.trim(),
                    kind: a.kind,
                    weight: Number(a.weight) || 0,
                  })),
                },
              },
              "Template saved.",
            );
            if (ok) {
              setName("");
              setView("list");
            }
          }}
        >
          <Field label="Template name" value={name} onChange={setName} required max={100} />
          <Block title="Modules and lessons">
            <ol className="space-y-3">
              {mods.map((m, i) => (
                <li key={i} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[12rem] flex-1">
                      <Field
                        label={`Module ${i + 1} title`}
                        value={m.title}
                        onChange={(v) => setMod(i, (x) => ({ ...x, title: v }))}
                        max={140}
                      />
                    </div>
                    <button
                      type="button"
                      className="min-h-[36px] px-2 text-sm underline disabled:opacity-40"
                      disabled={i === 0}
                      onClick={() =>
                        setMods(mods.map((x, k) => (k === i - 1 ? m : k === i ? mods[i - 1] : x)))
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="min-h-[36px] px-2 text-sm underline disabled:opacity-40"
                      disabled={i === mods.length - 1}
                      onClick={() =>
                        setMods(mods.map((x, k) => (k === i + 1 ? m : k === i ? mods[i + 1] : x)))
                      }
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="min-h-[36px] px-2 text-sm text-red-700 underline"
                      onClick={() => setMods(mods.filter((_, k) => k !== i))}
                    >
                      Remove module
                    </button>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {m.lessons.map((l, j) => (
                      <li key={j} className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
                        <input
                          className="input"
                          aria-label={`Module ${i + 1} lesson ${j + 1} title`}
                          placeholder="Lesson title"
                          value={l.title}
                          maxLength={140}
                          onChange={(e) =>
                            setMod(i, (x) => ({
                              ...x,
                              lessons: x.lessons.map((y, k) =>
                                k === j ? { ...y, title: e.target.value } : y,
                              ),
                            }))
                          }
                        />
                        <select
                          className="input"
                          aria-label={`Module ${i + 1} lesson ${j + 1} kind`}
                          value={l.type}
                          onChange={(e) =>
                            setMod(i, (x) => ({
                              ...x,
                              lessons: x.lessons.map((y, k) =>
                                k === j ? { ...y, type: e.target.value } : y,
                              ),
                            }))
                          }
                        >
                          {LESSON_TYPES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="text-sm text-red-700 underline"
                          onClick={() =>
                            setMod(i, (x) => ({
                              ...x,
                              lessons: x.lessons.filter((_, k) => k !== j),
                            }))
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="mt-2 text-sm text-navy underline"
                    onClick={() =>
                      setMod(i, (x) => ({
                        ...x,
                        lessons: [...x.lessons, { title: "", type: "reading" }],
                      }))
                    }
                  >
                    Add a lesson
                  </button>
                </li>
              ))}
            </ol>
            {mods.length < 40 && (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() =>
                  setMods([
                    ...mods,
                    {
                      title: `Module ${mods.length + 1}`,
                      lessons: [{ title: "", type: "reading" }],
                    },
                  ])
                }
              >
                Add a module
              </button>
            )}
          </Block>
          <Block
            title="Assessments"
            hint="Optional. If you add any, their weights must add up to 100."
          >
            <ul className="space-y-1">
              {ass.map((a, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[1fr_9rem_6rem_auto]">
                  <input
                    className="input"
                    aria-label={`Assessment ${i + 1} title`}
                    placeholder="Title"
                    value={a.title}
                    onChange={(e) =>
                      setAss(ass.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))
                    }
                  />
                  <select
                    className="input"
                    aria-label={`Assessment ${i + 1} kind`}
                    value={a.kind}
                    onChange={(e) =>
                      setAss(ass.map((x, k) => (k === i ? { ...x, kind: e.target.value } : x)))
                    }
                  >
                    {ASSESS_KINDS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    aria-label={`Assessment ${i + 1} weight`}
                    inputMode="decimal"
                    placeholder="Weight %"
                    value={a.weight}
                    onChange={(e) =>
                      setAss(
                        ass.map((x, k) =>
                          k === i ? { ...x, weight: e.target.value.replace(/[^0-9.]/g, "") } : x,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="text-sm text-red-700 underline"
                    onClick={() => setAss(ass.filter((_, k) => k !== i))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="text-sm text-navy underline"
              onClick={() => setAss([...ass, { title: "", kind: "quiz", weight: "" }])}
            >
              Add an assessment
            </button>
            {ass.length > 0 && (
              <p
                className={`text-sm ${Math.abs(weight - 100) < 0.01 ? "text-forest" : "text-gold-dark"}`}
              >
                Weights add up to {weight}%.
              </p>
            )}
          </Block>
          {problems.length > 0 && (
            <Banner tone="warn">
              {problems[0]}
              {problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}
            </Banner>
          )}
        </FormCard>
      )}
    </div>
  );
}
