// A59 — shared pieces for the A59 hand-built screens (trainer practice, training office, help, wellbeing desk, examiners, regulatory register).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui56 (Field, Card, Figure, useCall) and ui57 (asArr, str, num, DataTable).
// Nothing here asks a person for an id or for JSON; every list is shown as readable rows with the actions that belong to it.
import { useId, useMemo, useState, type ReactNode } from "react";
import { Badge } from "./Primitives";
import { Pick, type Opt } from "./ui52";
import { useGet } from "./ui51";
import { Card, Field, toneOf, type Tone } from "./ui56";
import { asArr, first, label, rec, str, type Rec } from "./ui57";

/** The first present text among several field names of a record. */
export const pick = (r: Rec, ...keys: string[]): string => first(...keys.map((k) => r[k]));
/** A record's id as text. */
export const idOf = (r: Rec): string => str(r.id);
/** Date and time as text, or a dash. */
export const stampOf = (v: unknown): string => {
  const s = str(v);
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};
export const dayOf = (v: unknown): string => {
  const s = str(v);
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(undefined, { dateStyle: "medium" });
};
/** Whole days from now until a date; negative when it has passed. */
export const daysUntil = (v: unknown, now = Date.now()): number | null => {
  const s = str(v);
  if (!s) return null;
  const t = new Date(s).getTime();
  return Number.isNaN(t) ? null : Math.ceil((t - now) / 86400000);
};
/** A person's name from the usual places a record keeps it. */
export const whoIs = (r: Rec, ...keys: string[]): string => {
  const own = pick(r, ...keys, "fullName", "name", "email");
  if (own) return own;
  for (const k of ["user", "student", "trainer", "owner", "actor", "examiner", "author"]) {
    const o = rec(r[k]);
    const n = pick(o, "fullName", "name", "email");
    if (n) return n;
  }
  return "";
};
export const toLines = (s: string): string[] =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
export const num0 = (s: string, fallback = 0): number => {
  const n = Number(s);
  return Number.isFinite(n) && s.trim() !== "" ? n : fallback;
};

export type Meta = { k: string; v: ReactNode };

/** A list of records as cards: a heading, a status badge, a few labelled facts, optional body text and actions. */
export function ItemList<T extends Rec>({
  rows,
  title,
  status,
  meta,
  body,
  actions,
  empty = "Nothing here yet.",
  tone,
}: {
  rows: T[];
  title: (r: T) => string;
  status?: (r: T) => string;
  meta?: (r: T) => Meta[];
  body?: (r: T) => ReactNode;
  actions?: (r: T) => ReactNode;
  empty?: string;
  tone?: (r: T) => Tone | undefined;
}) {
  if (!rows.length) return <p className="text-sm text-ink/60">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r, i) => {
        const st = status?.(r) ?? "";
        const facts = (meta?.(r) ?? []).filter(
          (m) => m.v !== "" && m.v !== null && m.v !== undefined && m.v !== "—",
        );
        const edge = tone?.(r);
        return (
          <li
            key={idOf(r) || String(i)}
            className={`border p-3 text-sm ${edge === "danger" ? "border-red-300 bg-red-50/40" : edge === "warn" ? "border-gold/60 bg-gold/5" : "border-line bg-white"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="min-w-0 font-medium">{title(r) || `Item ${i + 1}`}</span>
              {st && <Badge tone={toneOf(st)}>{label(st)}</Badge>}
            </div>
            {facts.length > 0 && (
              <dl className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                {facts.map((m) => (
                  <div key={m.k} className="flex gap-1">
                    <dt className="text-ink/60">{m.k}:</dt>
                    <dd className="min-w-0 break-words">{m.v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {body && <div className="mt-2">{body(r)}</div>}
            {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions(r)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** A small box that asks for a written reason or note, then runs `onSubmit`. */
export function NoteBox({
  labelText,
  submit,
  onSubmit,
  min = 0,
  busy,
  danger,
  rows = 2,
  hint,
  initial = "",
}: {
  labelText: string;
  submit: string;
  onSubmit: (text: string) => void | Promise<void>;
  min?: number;
  busy?: boolean;
  danger?: boolean;
  rows?: number;
  hint?: string;
  initial?: string;
}) {
  const [text, setText] = useState(initial);
  const short = text.trim().length < min;
  return (
    <div className="space-y-1">
      <Field
        label={labelText}
        value={text}
        onChange={setText}
        area
        rows={rows}
        hint={hint ?? (min ? `At least ${min} characters.` : undefined)}
      />
      <button
        type="button"
        disabled={busy || short}
        onClick={async () => {
          await onSubmit(text.trim());
          setText("");
        }}
        className={`min-h-[40px] px-3 py-1 text-sm text-white disabled:opacity-50 ${danger ? "bg-red-700" : "bg-navy"}`}
      >
        {submit}
      </button>
    </div>
  );
}

/** A primary button with the same look everywhere. */
export function Go({
  children,
  onClick,
  busy,
  disabled,
  quiet,
  danger,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  quiet?: boolean;
  danger?: boolean;
  type?: "button" | "submit";
}) {
  const look = quiet
    ? "border border-line bg-white text-ink hover:border-navy"
    : danger
      ? "bg-red-700 text-white"
      : "bg-navy text-white";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      className={`min-h-[40px] px-3 py-1.5 text-sm disabled:opacity-50 ${look}`}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

/** Radio-style choice among a few labelled options, each with a plain-words description. */
export function Options<T extends string>({
  labelText,
  value,
  onChange,
  options,
}: {
  labelText: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; note?: string }[];
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium">{labelText}</legend>
      <div className="mt-1 space-y-1">
        {options.map((o) => (
          <label
            key={o.id}
            className={`flex cursor-pointer items-start gap-2 border p-2 text-sm ${value === o.id ? "border-navy bg-cream/60" : "border-line bg-white"}`}
          >
            <input
              type="radio"
              name={name}
              className="mt-1"
              checked={value === o.id}
              onChange={() => onChange(o.id)}
            />
            <span>
              {o.label}
              {o.note && <span className="block text-xs text-ink/60">{o.note}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A short block of facts as a line of labelled figures. */
export function Tally({ items }: { items: { k: string; v: ReactNode; tone?: Tone }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {items.map((i) => (
        <div key={i.k}>
          <dt className="text-xs uppercase tracking-wide text-ink/55">{i.k}</dt>
          <dd
            className={
              i.tone === "danger"
                ? "font-medium text-red-700"
                : i.tone === "warn"
                  ? "font-medium text-gold-dark"
                  : i.tone === "ok"
                    ? "font-medium text-forest"
                    : "font-medium"
            }
          >
            {i.v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type CourseOpt = {
  id: string;
  title: string;
  unit?: { code?: string; title?: string } | null;
  assignments: { id: string; title: string; totalMarks: number }[];
  assessments: {
    id: string;
    title: string;
    type?: string;
    totalMarks?: number;
    isDraft?: boolean;
  }[];
};
/** The trainer's courses with their assignments and assessments. */
export function useTeachingCourses() {
  const q = useGet<unknown>("/trainer-self/course-options");
  const courses = useMemo<CourseOpt[]>(
    () =>
      asArr<Rec>(q.data).map((c) => ({
        id: str(c.id),
        title: str(c.title),
        unit: rec(c.unit),
        assignments: asArr<Rec>(c.assignments).map((a) => ({
          id: str(a.id),
          title: str(a.title),
          totalMarks: Number(a.totalMarks ?? 0),
        })),
        assessments: asArr<Rec>(c.assessments).map((a) => ({
          id: str(a.id),
          title: str(a.title),
          type: str(a.type),
          totalMarks: Number(a.totalMarks ?? 0),
          isDraft: a.isDraft === true,
        })),
      })),
    [q.data],
  );
  const options: Opt[] = useMemo(
    () =>
      courses.map((c) => ({
        id: c.id,
        label: `${c.unit?.code ? `${c.unit.code} · ` : ""}${c.title}`,
      })),
    [courses],
  );
  return { courses, options, busy: q.busy, err: q.err };
}

/** Picks a course and one of its assignments. */
export function AssignmentPick({
  courses,
  courseId,
  setCourseId,
  assignmentId,
  setAssignmentId,
}: {
  courses: CourseOpt[];
  courseId: string;
  setCourseId: (v: string) => void;
  assignmentId: string;
  setAssignmentId: (v: string) => void;
}) {
  const c = courses.find((x) => x.id === courseId);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Pick
        label="Course"
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setAssignmentId("");
        }}
        options={courses.map((x) => ({ id: x.id, label: x.title }))}
        none="Choose a course…"
      />
      <Pick
        label="Assignment"
        value={assignmentId}
        onChange={setAssignmentId}
        options={(c?.assignments ?? []).map((a) => ({
          id: a.id,
          label: `${a.title} (out of ${a.totalMarks})`,
        }))}
        none={courseId ? "Choose an assignment…" : "Choose a course first"}
      />
    </div>
  );
}

/** A wide labelled panel for one job on a screen, with an optional note beneath the heading. */
export function Panel({
  title,
  note,
  children,
  action,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card title={title} action={action}>
      {note && <p className="mb-2 text-xs text-ink/60">{note}</p>}
      <div className="space-y-3">{children}</div>
    </Card>
  );
}

/** Words for a count: "3 open", "no open". */
export const countWords = (n: number, one: string, none = `no ${one}`) =>
  n === 0 ? none : `${n} ${one}`;

/** Reads a keyed list out of the first of several possible response shapes. */
export const rowsOf = (d: unknown, ...keys: string[]): Rec[] => asArr<Rec>(d, ...keys);

export type Staff = { id: string; name: string; role: string };
/** Staff names by user id, read from the staff picker route. When a role may not read it, `ok` is false and names fall back to "a colleague". */
export function useStaffNames() {
  const q = useGet<unknown>("/quality-reviews/people");
  const staff = useMemo<Staff[]>(
    () =>
      asArr<Rec>(q.data, "people", "items", "rows", "staff")
        .map((p) => ({
          id: pick(p, "userId", "id"),
          name: pick(p, "fullName", "name", "label", "email"),
          role: pick(p, "role"),
        }))
        .filter((p) => p.id),
    [q.data],
  );
  const nameOf = (id: string, fallback = "A colleague") =>
    staff.find((s) => s.id === id)?.name || fallback;
  const options: Opt[] = staff.map((s) => ({
    id: s.id,
    label: `${s.name}${s.role ? ` · ${label(s.role).toLowerCase()}` : ""}`,
  }));
  return { staff, nameOf, options, ok: !q.err && !q.busy, busy: q.busy };
}
