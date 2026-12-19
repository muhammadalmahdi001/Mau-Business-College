// A62 ADM — how the catalogue is organised: course categories and course archive.
// Real routes (under /registry-adm39): GET|POST /categories, POST /categories/:id/rename, POST /categories/:id/move, POST /categories/:id/retire, POST /categories/assign,
// GET|POST /course-archive, POST /course-archive/restore.
import { useMemo, useState } from "react";
import { Loaded, day, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, whole } from "../ui62";

const B = "/registry-adm39";
type Cat = {
  id: string;
  code: string;
  name: string;
  parentId: string;
  depth: number;
  courses: number;
};

function flatten(d: unknown): Cat[] {
  const out: Cat[] = [];
  const walk = (rows: Rec[], depth: number, parent: string) => {
    for (const r of rows) {
      out.push({
        id: str(r.id),
        code: str(r.code),
        name: str(r.name),
        parentId: str(r.parentId ?? parent),
        depth,
        courses: num(r.courses ?? r.courseCount ?? r.count),
      });
      const kids = asArr<Rec>(r.children);
      if (kids.length) walk(kids, depth + 1, str(r.id));
    }
  };
  const top = asArr<Rec>(rec(d).tree ?? rec(d).categories ?? d);
  walk(top, 0, "");
  return out;
}

function descendants(all: Cat[], id: string): Set<string> {
  const s = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of all)
      if (c.parentId && s.has(c.parentId) && !s.has(c.id)) {
        s.add(c.id);
        grew = true;
      }
  }
  return s;
}

export function CategoriesPanel() {
  const q = useGet<unknown>(`${B}/categories`);
  const courses = useCourseList();
  const all = useMemo(() => flatten(q.data), [q.data]);
  const [sel, setSel] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [parent, setParent] = useState("");
  const [order, setOrder] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [rename, setRename] = useState("");
  const [courseId, setCourseId] = useState("");
  const [assignTo, setAssignTo] = useState("");
  const act = useAction(q.reload);
  const cur = all.find((c) => c.id === sel);
  const opts = all.map((c) => ({
    id: c.id,
    label: `${"— ".repeat(c.depth)}${c.name} (${c.code})`,
  }));
  const blocked = cur ? descendants(all, cur.id) : new Set<string>();
  const codeOk = /^[A-Za-z0-9_-]{2,30}$/.test(code);
  const ord = order.trim() === "" ? undefined : whole(order);
  const problem = !codeOk
    ? "The code is 2 to 30 letters, numbers, dashes or underscores."
    : name.trim().length < 3
      ? "Give the category a name of at least 3 characters."
      : ord === null
        ? "Sort order must be a whole number."
        : "";
  return (
    <div className="space-y-4">
      <Section
        title="Category tree"
        note="Courses are grouped under these categories in the catalogue and in reports."
      >
        <Loaded q={q}>
          {() =>
            all.length ? (
              <>
                <Stats>
                  <Stat label="Categories" value={all.length} />
                  <Stat label="Top level" value={all.filter((c) => c.depth === 0).length} />
                  <Stat label="Courses placed" value={all.reduce((n, c) => n + c.courses, 0)} />
                </Stats>
                <ul className="space-y-1" aria-label="Categories">
                  {all.map((c) => (
                    <li key={c.id} style={{ marginLeft: `${c.depth * 20}px` }}>
                      <button
                        type="button"
                        aria-pressed={sel === c.id}
                        onClick={() => {
                          setSel(c.id);
                          setRename(c.name);
                          setMoveTo(c.parentId);
                        }}
                        className={`flex min-h-[44px] w-full items-center justify-between gap-2 border px-3 text-left text-sm ${sel === c.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                      >
                        <span>
                          <span className="font-medium">{c.name}</span>{" "}
                          <span className="text-xs text-ink/55">{c.code}</span>
                        </span>
                        <span className="text-xs text-ink/60">
                          {c.courses} course{c.courses === 1 ? "" : "s"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-ink/60">No categories yet. Add the first one below.</p>
            )
          }
        </Loaded>
      </Section>
      {cur && (
        <Section
          title={`Change “${cur.name}”`}
          note="Renaming and moving keep every course where it is."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <FormCard
              title="Rename"
              submit="Rename"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={rename.trim().length < 3 || rename.trim() === cur.name}
              onSubmit={() =>
                act.run(
                  `${B}/categories/${cur.id}/rename`,
                  "POST",
                  { name: rename.trim() },
                  "Renamed.",
                )
              }
            >
              <Field label="New name" value={rename} onChange={setRename} max={120} />
            </FormCard>
            <FormCard
              title="Move"
              submit="Move"
              busy={act.busy}
              disabled={moveTo === cur.parentId}
              onSubmit={() =>
                act.run(
                  `${B}/categories/${cur.id}/move`,
                  "POST",
                  { parentId: moveTo || null },
                  "Moved.",
                )
              }
            >
              <Select
                label="Under"
                value={moveTo}
                onChange={setMoveTo}
                options={opts.filter((o) => !blocked.has(o.id))}
                none="Top level"
                hint="A category cannot go inside itself or its own sub-categories."
              />
            </FormCard>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Retire this category"
              danger
              sure="Yes, retire it"
              onYes={() =>
                void act.run(
                  `${B}/categories/${cur.id}/retire`,
                  "POST",
                  undefined,
                  "Category retired.",
                )
              }
            />
            <span className="text-xs text-ink/60">
              Only categories with no active sub-categories and no courses can be retired.
            </span>
          </div>
        </Section>
      )}
      <FormCard
        title="Add a category"
        submit="Add category"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/categories`,
              "POST",
              {
                code: code.trim(),
                name: name.trim(),
                parentId: parent || null,
                ...(ord !== undefined && ord !== null ? { sortOrder: ord } : {}),
              },
              "Category added.",
            )
          ) {
            setCode("");
            setName("");
            setOrder("");
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Code"
            value={code}
            onChange={setCode}
            max={30}
            hint="Short and never reused, for example ENG-TECH."
          />
          <Field label="Name" value={name} onChange={setName} max={120} />
        </div>
        <div className="flex flex-wrap gap-3">
          <Select
            label="Under"
            value={parent}
            onChange={setParent}
            options={opts}
            none="Top level"
          />
          <NumBox label="Sort order (optional)" value={order} onChange={setOrder} />
        </div>
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <FormCard
        title="Put a course in a category"
        submit="Assign"
        busy={act.busy}
        disabled={!courseId || !assignTo}
        onSubmit={() =>
          act.run(
            `${B}/categories/assign`,
            "POST",
            { courseId, categoryId: assignTo },
            "Course placed.",
          )
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Course"
            value={courseId}
            onChange={setCourseId}
            options={courses.options}
            none="Choose a course"
          />
          <Select
            label="Category"
            value={assignTo}
            onChange={setAssignTo}
            options={opts}
            none="Choose a category"
          />
        </div>
      </FormCard>
    </div>
  );
}

export function CourseArchivePanel() {
  const [all, setAll] = useState<"mine" | "all">("mine");
  const q = useGet<unknown>(`${B}/course-archive?all=${all === "all"}`, [all]);
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Archive a course"
        note="An archived course closes to new enrolments and leaves the catalogue. Learners' records are kept."
        submit="Archive the course"
        danger
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!courseId || reason.trim().length < 5}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/course-archive`,
              "POST",
              { courseId, reason: reason.trim() },
              "Course archived.",
            )
          ) {
            setCourseId("");
            setReason("");
          }
        }}
      >
        <Select
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Choose a course"
        />
        <Field
          label="Why"
          value={reason}
          onChange={setReason}
          max={300}
          hint="At least 5 characters. Kept in the record."
        />
      </FormCard>
      <Section
        title="Archived courses"
        action={
          <Segmented
            name="Show"
            value={all}
            onChange={setAll}
            options={[
              { id: "mine", label: "Currently archived" },
              { id: "all", label: "Include restored" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No course is archived."
              title={(r) => str(r.title ?? r.courseTitle ?? rec(r.course).title ?? r.courseId)}
              status={(r) => (r.restoredAt ? "restored" : "archived")}
              meta={(r) => [
                { k: "Archived", v: day(str(r.archivedAt)) },
                { k: "Reason", v: str(r.reason) },
                { k: "Restored", v: r.restoredAt ? day(str(r.restoredAt)) : "" },
              ]}
              actions={(r) =>
                r.restoredAt ? null : (
                  <TwoStep
                    label="Restore"
                    sure="Yes, restore"
                    onYes={() =>
                      void act.run(
                        `${B}/course-archive/restore`,
                        "POST",
                        { courseId: str(r.courseId ?? rec(r.course).id) },
                        "Course restored.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
      </Section>
      <Banner tone="neutral">Restoring reopens the course exactly as it was when archived.</Banner>
      <Go quiet onClick={q.reload}>
        Refresh
      </Go>
    </div>
  );
}
