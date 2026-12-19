// A62 — shared pieces for the batch 62 hand-built screens (test packs, lesson authoring, administration, forums, developer and release desks).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui56 (Field, Card, Figure), ui57 (asArr, str, num), ui59 (ItemList, Go, Panel), ui60 (FormCard, Select) and ui61 (AutoTable, FactList).
// Nothing here asks for an id or for JSON: lessons are picked from a course outline, files are picked from the device, results are shown as tables and facts.
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { apiFetch } from "../../lib/api";
import { useGet } from "./ui51";
import { Card, type Tone } from "./ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "./ui57";
import { Go } from "./ui59";
import { Select } from "./ui60";
import { AutoTable, FactList, plain, useCourseList, type Opt } from "./ui61";

/* ---------- running a request and keeping what came back ---------- */

/** Runs one request and keeps the answer, so a screen can show what the server returned. */
export function useResult<T = unknown>() {
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [at, setAt] = useState<number | null>(null);
  const run = useCallback(async (path: string, method = "GET", body?: unknown) => {
    setBusy(true);
    setErr("");
    try {
      const d = await apiFetch<T>(path, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      setData(d);
      setAt(Date.now());
      return d;
    } catch (e) {
      setErr((e as Error).message || "That did not work. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => {
    setData(null);
    setErr("");
    setAt(null);
  }, []);
  return { data, busy, err, at, run, clear };
}

/* ---------- showing an answer of unknown shape ---------- */

/** Shows a server answer: a list as a table, a record as facts, and every list inside a record as its own table. */
export function ResultView({
  data,
  skip = [],
  caption = "Result",
  max = 8,
}: {
  data: unknown;
  skip?: string[];
  caption?: string;
  max?: number;
}) {
  if (data === null || data === undefined) return null;
  if (Array.isArray(data)) {
    if (!data.length) return <p className="text-sm text-ink/60">Nothing came back.</p>;
    if (data.every((x) => typeof x !== "object" || x === null))
      return (
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {data.map((x, i) => (
            <li key={i}>{plain(x)}</li>
          ))}
        </ul>
      );
    return <AutoTable rows={data.map(rec)} caption={caption} max={max} />;
  }
  if (typeof data !== "object") return <p className="text-sm">{plain(data)}</p>;
  const o = rec(data);
  const lists = Object.entries(o).filter(
    ([k, v]) => Array.isArray(v) && v.length && !skip.includes(k),
  );
  return (
    <div className="space-y-3">
      <FactList data={o} skip={[...skip, ...lists.map(([k]) => k)]} />
      {lists.map(([k, v]) => (
        <div key={k}>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-ink/55">{words(k)}</p>
          <ResultView data={v} caption={words(k)} max={max} />
        </div>
      ))}
    </div>
  );
}

/** A button that runs one request and shows the answer underneath. */
export function Probe({
  label,
  path,
  method = "GET",
  body,
  hint,
  quiet,
  skip,
  disabled,
  title,
}: {
  label: string;
  path: string;
  method?: string;
  body?: unknown;
  hint?: string;
  quiet?: boolean;
  skip?: string[];
  disabled?: boolean;
  title?: string;
}) {
  const r = useResult();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Go
          busy={r.busy}
          quiet={quiet}
          disabled={disabled}
          onClick={() => void r.run(path, method, body)}
        >
          {label}
        </Go>
        {hint && <span className="text-xs text-ink/60">{hint}</span>}
      </div>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && <ResultView data={r.data} skip={skip} caption={title ?? label} />}
    </div>
  );
}

/* ---------- picking a lesson ---------- */

export type OutlineLesson = { id: string; title: string; moduleTitle: string };
export type Outline = {
  title: string;
  modules: { id: string; title: string; lessons: { id: string; title: string }[] }[];
  lessons: OutlineLesson[];
  outcomes: string[];
};

/** A course's modules and lessons, read from its outline. */
export function useOutline(courseId: string) {
  const q = useGet<unknown>(courseId ? `/content/course/${courseId}/outline` : null, [courseId]);
  const outline = useMemo<Outline>(() => {
    const o = rec(q.data);
    const modules = asArr<Rec>(o.modules).map((m) => ({
      id: str(m.id),
      title: str(m.title),
      lessons: asArr<Rec>(m.lessons).map((l) => ({ id: str(l.id), title: str(l.title) })),
    }));
    return {
      title: str(rec(o.course).title),
      modules,
      lessons: modules.flatMap((m) =>
        m.lessons.map((l) => ({ id: l.id, title: l.title, moduleTitle: m.title })),
      ),
      outcomes: asArr<string>(rec(rec(o.course).unit).learningOutcomes).map((x) => str(x)),
    };
  }, [q.data]);
  return { outline, busy: q.busy && !q.data, err: q.err, reload: q.reload };
}

export type LessonPick = {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  moduleId: string;
  outline: Outline;
};

/** Course, then lesson: the two choices nearly every authoring panel starts from. */
export function LessonScope({
  value,
  onChange,
  needLesson = true,
  children,
}: {
  value: { courseId: string; lessonId: string };
  onChange: (v: { courseId: string; lessonId: string }) => void;
  needLesson?: boolean;
  children: (p: LessonPick) => ReactNode;
}) {
  const courses = useCourseList();
  const { outline, busy, err } = useOutline(value.courseId);
  const lesson = outline.lessons.find((l) => l.id === value.lessonId);
  const moduleId =
    outline.modules.find((m) => m.lessons.some((l) => l.id === value.lessonId))?.id ?? "";
  const lessonOpts: Opt[] = outline.lessons.map((l) => ({
    id: l.id,
    label: `${l.moduleTitle ? `${l.moduleTitle} · ` : ""}${l.title}`,
  }));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={value.courseId}
          onChange={(v) => onChange({ courseId: v, lessonId: "" })}
          options={courses.options}
          none={courses.busy ? "Loading courses…" : "Choose a course"}
        />
        {needLesson && (
          <Select
            label="Lesson"
            value={value.lessonId}
            onChange={(v) => onChange({ courseId: value.courseId, lessonId: v })}
            options={lessonOpts}
            none={
              !value.courseId
                ? "Choose a course first"
                : busy
                  ? "Loading lessons…"
                  : lessonOpts.length
                    ? "Choose a lesson"
                    : "This course has no lessons yet"
            }
            disabled={!value.courseId}
          />
        )}
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
      {!value.courseId && <p className="text-sm text-ink/60">Choose a course to begin.</p>}
      {value.courseId && (!needLesson || lesson) && !err
        ? children({
            courseId: value.courseId,
            lessonId: value.lessonId,
            lessonTitle: lesson?.title ?? "",
            moduleId,
            outline,
          })
        : value.courseId &&
          needLesson &&
          !busy &&
          !err && <p className="text-sm text-ink/60">Now choose a lesson.</p>}
    </div>
  );
}

/* ---------- small display pieces ---------- */

export function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: ReactNode;
  tone?: Tone;
  hint?: string;
}) {
  const colour =
    tone === "danger"
      ? "text-red-700"
      : tone === "warn"
        ? "text-gold-dark"
        : tone === "ok"
          ? "text-forest"
          : "text-ink";
  return (
    <div className="border border-line bg-white p-3">
      <p className="text-xs uppercase tracking-wide text-ink/55">{label}</p>
      <p className={`mt-0.5 font-display text-xl ${colour}`}>{value}</p>
      {hint && <p className="text-xs text-ink/55">{hint}</p>}
    </div>
  );
}

export const Stats = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
);

/** A boxed section that explains itself in one line. */
export function Section({
  title,
  note,
  children,
  action,
  tone,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  action?: ReactNode;
  tone?: Tone;
}) {
  return (
    <Card title={title} action={action} tone={tone}>
      {note && <p className="mb-2 text-xs text-ink/60">{note}</p>}
      <div className="space-y-3">{children}</div>
    </Card>
  );
}

/** Several files chosen from the device, read as text. */
export function FilesPick({
  label,
  accept,
  max = 200,
  maxBytes = 400_000,
  onFiles,
  hint,
}: {
  label: string;
  accept?: string;
  max?: number;
  maxBytes?: number;
  onFiles: (files: { file: string; src: string }[]) => void;
  hint?: string;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const read = async (list: FileList | null) => {
    if (!list || !list.length) return;
    const out: { file: string; src: string }[] = [];
    let skipped = 0;
    for (const f of Array.from(list).slice(0, max)) {
      if (f.size > maxBytes) {
        skipped++;
        continue;
      }
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      out.push({ file: rel.slice(0, 200), src: await f.text() });
    }
    setNote(
      `${out.length} file${out.length === 1 ? "" : "s"} ready${skipped ? `; ${skipped} skipped for size (over ${Math.round(maxBytes / 1000)} KB)` : ""}${list.length > max ? `; only the first ${max} were read` : ""}.`,
    );
    onFiles(out);
  };
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        type="file"
        multiple
        accept={accept}
        className="mt-1 block min-h-[44px] w-full text-sm"
        onChange={(e) => void read(e.target.files)}
      />
      {note && (
        <p role="status" className="mt-1 text-xs text-ink/70">
          {note}
        </p>
      )}
    </div>
  );
}

/** A number box that keeps the text while typing and hands back a number or null. */
export function NumBox({
  label,
  value,
  onChange,
  hint,
  min,
  max,
  step,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-[10rem] flex-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          type="number"
          min={min}
          max={max}
          step={step}
          className="input w-full"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && <span className="text-sm text-ink/60">{suffix}</span>}
      </div>
    </div>
  );
}

export const whole = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? Math.round(n) : null;
};
export const real = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};
export const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
export const countOf = (d: unknown, ...keys: string[]) => asArr<Rec>(d, ...keys).length;
export const numOf = (r: Rec, ...keys: string[]) => {
  for (const k of keys) if (r[k] !== undefined && r[k] !== null) return num(r[k]);
  return 0;
};

/** The signed-in person's role, read once from /me/whoami (empty until it arrives). */
let roleCache = "";
export function useCurrentRole(): string {
  const [role, setRole] = useState(roleCache);
  useEffect(() => {
    if (roleCache) return;
    let live = true;
    apiFetch<{ role?: string }>("/me/whoami")
      .then((w) => {
        roleCache = String(w.role ?? "");
        if (live) setRole(roleCache);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return role;
}
