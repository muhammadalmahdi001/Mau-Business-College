// A60 LMS007 — course structure: the programme, unit, course, module, lesson and topic levels as a readable outline, a health check that lists problems in plain words,
// and moves for modules and lessons (one step up or down, or straight to a position).
// Real routes (under /registry-lms38): GET /courses/:id/hierarchy, GET /courses/:id/hierarchy/check, POST /modules/:id/move, POST /lessons/:id/move.
// Trainers see their own courses (GET /trainer-self/course-options); administrators see every active course (GET /courses?state=active).
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow } from "../ui56";
import {
  Banner,
  ColumnChart,
  Hint,
  asArr,
  bool,
  num,
  rec,
  saveCsv,
  str,
  usePersisted,
  type Rec,
} from "../ui57";
import { Pick, type Opt } from "../ui52";
import { Go, idOf, pick } from "../ui59";
import { Aside, Block, State, lengthOf } from "../ui60";

const B = "/registry-lms38";
const LEVELS = ["Programme", "Unit", "Course", "Module", "Lesson", "Topic"];

type Lesson = {
  id: string;
  title: string;
  order: number;
  type: string;
  published: boolean;
  minutes: number;
  topics: number;
};
type Module = { id: string; title: string; order: number; lessons: Lesson[] };

function readTree(d: Rec | null): { title: string; unit: Rec; modules: Module[]; totals: Rec } {
  const dd = d ?? {};
  const modules = asArr<Rec>(dd, "modules").map((m) => ({
    id: idOf(m),
    title: str(m.title, "Untitled module"),
    order: num(m.order),
    lessons: asArr<Rec>(m, "lessons").map((l) => ({
      id: idOf(l),
      title: str(l.title, "Untitled lesson"),
      order: num(l.order),
      type: str(l.type),
      published: bool(l.published),
      minutes: num(l.minutes),
      topics: num(l.topics),
    })),
  }));
  return { title: str(rec(dd.course).title), unit: rec(dd.unit), modules, totals: rec(dd.totals) };
}

function LessonRow({
  lesson,
  index,
  count,
  onMove,
  busy,
}: {
  lesson: Lesson;
  index: number;
  count: number;
  onMove: (id: string, pos: number) => void;
  busy: boolean;
}) {
  const [to, setTo] = useState("");
  return (
    <li className="border border-line bg-white p-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            <span className="mr-1 text-ink/50">{index + 1}.</span>
            {lesson.title}
          </p>
          <p className="text-xs text-ink/60">
            {lesson.type ? `${lesson.type.toLowerCase()} · ` : ""}
            {lesson.minutes ? lengthOf(lesson.minutes) : "no length set"} ·{" "}
            {lesson.topics === 1 ? "1 topic" : `${lesson.topics} topics`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <State tone={lesson.published ? "ok" : "warn"}>
            {lesson.published ? "Published" : "Draft"}
          </State>
          <button
            type="button"
            className="min-h-[36px] px-2 underline disabled:opacity-40"
            disabled={busy || index === 0}
            onClick={() => onMove(lesson.id, index)}
            aria-label={`Move ${lesson.title} up`}
          >
            ↑
          </button>
          <button
            type="button"
            className="min-h-[36px] px-2 underline disabled:opacity-40"
            disabled={busy || index === count - 1}
            onClick={() => onMove(lesson.id, index + 2)}
            aria-label={`Move ${lesson.title} down`}
          >
            ↓
          </button>
          <label className="sr-only" htmlFor={`pos-${lesson.id}`}>
            Move {lesson.title} to position
          </label>
          <input
            id={`pos-${lesson.id}`}
            className="input w-16"
            inputMode="numeric"
            placeholder="Pos."
            value={to}
            onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))}
          />
          <button
            type="button"
            className="min-h-[36px] px-2 underline disabled:opacity-40"
            disabled={
              busy || !to || Number(to) < 1 || Number(to) > count || Number(to) === index + 1
            }
            onClick={() => {
              onMove(lesson.id, Number(to));
              setTo("");
            }}
          >
            Move
          </button>
        </div>
      </div>
    </li>
  );
}

function ModuleBlock({
  mod,
  index,
  count,
  openAll,
  onMoveModule,
  onMoveLesson,
  busy,
}: {
  mod: Module;
  index: number;
  count: number;
  openAll: boolean;
  onMoveModule: (id: string, pos: number) => void;
  onMoveLesson: (id: string, pos: number) => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = open || openAll;
  const minutes = mod.lessons.reduce((s, l) => s + l.minutes, 0);
  const drafts = mod.lessons.filter((l) => !l.published).length;
  return (
    <li className="border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => setOpen(!shown)}
          className="min-h-[40px] min-w-0 flex-1 text-left"
        >
          <span className="font-medium">
            <span className="mr-1 text-ink/50">Module {index + 1}.</span>
            {mod.title}
          </span>
          <span className="block text-xs text-ink/60">
            {mod.lessons.length === 1 ? "1 lesson" : `${mod.lessons.length} lessons`} ·{" "}
            {minutes ? lengthOf(minutes) : "no length set"}
            {drafts > 0 && ` · ${drafts} in draft`}
          </span>
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="min-h-[36px] px-2 underline disabled:opacity-40"
            disabled={busy || index === 0}
            onClick={() => onMoveModule(mod.id, index)}
            aria-label={`Move module ${mod.title} up`}
          >
            ↑ Up
          </button>
          <button
            type="button"
            className="min-h-[36px] px-2 underline disabled:opacity-40"
            disabled={busy || index === count - 1}
            onClick={() => onMoveModule(mod.id, index + 2)}
            aria-label={`Move module ${mod.title} down`}
          >
            ↓ Down
          </button>
        </div>
      </div>
      {shown && (
        <div className="border-t border-line p-3">
          {mod.lessons.length === 0 ? (
            <p className="text-sm text-ink/60">This module has no lessons yet.</p>
          ) : (
            <ol className="space-y-1">
              {mod.lessons.map((l, i) => (
                <LessonRow
                  key={l.id}
                  lesson={l}
                  index={i}
                  count={mod.lessons.length}
                  onMove={onMoveLesson}
                  busy={busy}
                />
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}

export default function PlatformStructure({ source }: { source: "admin" | "trainer" }) {
  const [course, setCourse] = usePersisted(`a60.structure.${source}`, "");
  const list = useGet<unknown>(
    source === "admin" ? "/courses?state=active" : "/trainer-self/course-options",
  );
  const tree = useGet<Rec>(course ? `${B}/courses/${encodeURIComponent(course)}/hierarchy` : null);
  const check = useGet<Rec>(
    course ? `${B}/courses/${encodeURIComponent(course)}/hierarchy/check` : null,
  );
  const reloadAll = () => {
    tree.reload();
    check.reload();
  };
  const act = useAction(reloadAll);
  const [openAll, setOpenAll] = useState(false);
  const [filter, setFilter] = useState<"all" | "draft" | "empty">("all");
  const options = useMemo<Opt[]>(
    () =>
      asArr<Rec>(list.data, "items", "courses").map((c) => ({
        id: idOf(c),
        label: `${pick(rec(c.unit), "code") ? `${pick(rec(c.unit), "code")} · ` : ""}${pick(c, "title")}`,
      })),
    [list.data],
  );
  const t = useMemo(() => readTree(tree.data), [tree.data]);
  const problems = asArr<unknown>(check.data, "problems").map((p) =>
    typeof p === "string" ? p : str(rec(p).message ?? rec(p).problem),
  );
  const lessons = t.modules.flatMap((m) => m.lessons);
  const drafts = lessons.filter((l) => !l.published).length;
  const empties = t.modules.filter((m) => m.lessons.length === 0).length;
  const noTopics = lessons.filter((l) => l.topics === 0).length;
  const minutes = lessons.reduce((s, l) => s + l.minutes, 0);
  const visible = t.modules.filter((m) =>
    filter === "draft"
      ? m.lessons.some((l) => !l.published)
      : filter === "empty"
        ? m.lessons.length === 0
        : true,
  );
  const moveModule = (id: string, position: number) =>
    act.run(`${B}/modules/${encodeURIComponent(id)}/move`, "POST", { position }, "Module moved.");
  const moveLesson = (id: string, position: number) =>
    act.run(`${B}/lessons/${encodeURIComponent(id)}/move`, "POST", { position }, "Lesson moved.");
  const exportCsv = () =>
    saveCsv(
      `course-outline-${t.title.replace(/\W+/g, "-").toLowerCase() || "course"}.csv`,
      ["Module no.", "Module", "Lesson no.", "Lesson", "Type", "Minutes", "Topics", "Published"],
      t.modules.flatMap((m, mi) =>
        m.lessons.map((l, li) => [
          mi + 1,
          m.title,
          li + 1,
          l.title,
          l.type,
          l.minutes,
          l.topics,
          l.published ? "yes" : "no",
        ]),
      ),
    );
  return (
    <div className="space-y-4">
      <Loaded q={list}>
        {() => (
          <div className="max-w-xl">
            <Pick
              label="Course"
              value={course}
              onChange={setCourse}
              options={options}
              none="Choose a course…"
              hint={source === "trainer" ? "Courses you teach." : "Active courses."}
            />
          </div>
        )}
      </Loaded>
      {!course && (
        <Aside title="How this works">
          Pick a course to see its modules and lessons in order. You can move a module or a lesson
          up or down, and the page tells you about gaps such as empty modules.
        </Aside>
      )}
      {course && (
        <Loaded q={tree}>
          {() => (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-lg">{t.title}</h3>
                <p className="text-sm text-ink/60">
                  {[pick(t.unit, "code"), pick(t.unit, "title")].filter(Boolean).join(" · ") ||
                    "No unit attached"}
                </p>
                <ol
                  className="mt-2 flex flex-wrap items-center gap-1 text-xs text-ink/60"
                  aria-label="Levels"
                >
                  {LEVELS.map((l, i) => (
                    <li key={l} className="flex items-center gap-1">
                      <span
                        className={l === "Module" || l === "Lesson" ? "font-medium text-ink" : ""}
                      >
                        {l}
                      </span>
                      {i < LEVELS.length - 1 && <span aria-hidden="true">›</span>}
                    </li>
                  ))}
                </ol>
              </div>
              <FigureRow>
                <Figure label="Modules" value={num(t.totals.modules, t.modules.length)} />
                <Figure label="Lessons" value={num(t.totals.lessons, lessons.length)} />
                <Figure label="Topics" value={num(t.totals.topics)} />
                <Figure label="Study time" value={minutes ? lengthOf(minutes) : "Not set"} />
              </FigureRow>
              <Loaded q={check}>
                {() =>
                  problems.length === 0 ? (
                    <Banner tone="ok" title="The structure looks sound">
                      Modules and lessons are numbered in order with nothing missing.
                    </Banner>
                  ) : (
                    <Banner
                      tone="warn"
                      title={
                        problems.length === 1
                          ? "One thing to fix"
                          : `${problems.length} things to fix`
                      }
                    >
                      <ul className="mt-1 list-disc pl-5">
                        {problems.slice(0, 12).map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                      {problems.length > 12 && (
                        <p className="mt-1">…and {problems.length - 12} more.</p>
                      )}
                    </Banner>
                  )
                }
              </Loaded>
              <div className="grid gap-3 sm:grid-cols-3">
                <Figure
                  label="Lessons in draft"
                  value={drafts}
                  tone={drafts ? "warn" : "ok"}
                  hint="Students do not see these."
                />
                <Figure label="Empty modules" value={empties} tone={empties ? "warn" : "ok"} />
                <Figure
                  label="Lessons without topics"
                  value={noTopics}
                  tone={noTopics ? "warn" : "ok"}
                />
              </div>
              {t.modules.length > 1 && (
                <Block title="Study time by module">
                  <ColumnChart
                    label="Minutes of study in each module"
                    items={t.modules.map((m, i) => ({
                      label: `M${i + 1}`,
                      value: m.lessons.reduce((s, l) => s + l.minutes, 0),
                    }))}
                  />
                </Block>
              )}
              <Block
                title="Outline"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip on={filter === "all"} onClick={() => setFilter("all")}>
                      All modules
                    </Chip>
                    <Chip
                      on={filter === "draft"}
                      onClick={() => setFilter("draft")}
                      count={t.modules.filter((m) => m.lessons.some((l) => !l.published)).length}
                    >
                      With drafts
                    </Chip>
                    <Chip
                      on={filter === "empty"}
                      onClick={() => setFilter("empty")}
                      count={empties}
                    >
                      Empty
                    </Chip>
                    <Go quiet onClick={() => setOpenAll(!openAll)}>
                      {openAll ? "Fold all" : "Open all"}
                    </Go>
                    <Go quiet onClick={exportCsv} disabled={!lessons.length}>
                      Download outline
                    </Go>
                  </div>
                }
              >
                {visible.length === 0 ? (
                  <p className="text-sm text-ink/60">
                    {t.modules.length
                      ? "No module matches that filter."
                      : "This course has no modules yet. Add modules in the lesson builder."}
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {visible.map((m) => (
                      <ModuleBlock
                        key={m.id}
                        mod={m}
                        index={t.modules.findIndex((x) => x.id === m.id)}
                        count={t.modules.length}
                        openAll={openAll}
                        onMoveModule={moveModule}
                        onMoveLesson={moveLesson}
                        busy={act.busy}
                      />
                    ))}
                  </ol>
                )}
                <Notice msg={act.msg} err={act.err} />
                <Hint>
                  Moving something renumbers the others so there are no gaps. The page reloads after
                  each move.
                </Hint>
              </Block>
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
