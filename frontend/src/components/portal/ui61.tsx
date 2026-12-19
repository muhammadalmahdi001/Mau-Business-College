// A61 — shared pieces for the batch 61 hand-built screens (question bank, quiz studio, quality review, exam office, security, administration, performance checks).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui56 (Figure, Card, Field), ui57 (asArr, str, num, DataTable), ui59 (ItemList, Go, Panel) and ui60 (FormCard, Block, Select, RowGrid).
// Nothing here asks a person for an id or for JSON: units, assessments, courses and people are picked from lists, and answers are ticked, not typed as code.
import { useId, useMemo, useState, type ReactNode } from "react";
import { Badge } from "./Primitives";
import { EmptyState } from "./StateViews";
import { useGet } from "./ui51";
import { Card, StatusPill, toneOf, type Tone } from "./ui56";
import { asArr, label as words, rec, str, type Rec } from "./ui57";
import { Go } from "./ui59";
import { openOrDownloadBlob } from "../../lib/api";
import { getToken } from "../../lib/token-store";

export type Opt = { id: string; label: string };

/* ---------- pickers ---------- */

/** Units a person may work in: a trainer's own units, or every unit for office roles. Either list may be refused for a role, so both are tried. */
export function useUnitOptions() {
  const mine = useGet<unknown>("/trainer-self/course-options");
  const all = useGet<unknown>("/courses/admin/form-options");
  const options = useMemo<Opt[]>(() => {
    const seen = new Map<string, string>();
    for (const c of asArr<Rec>(mine.data)) {
      const u = rec(c.unit);
      if (str(u.id)) seen.set(str(u.id), `${str(u.code)} · ${str(u.title)}`);
    }
    for (const u of asArr<Rec>(all.data, "units")) {
      if (str(u.id) && !seen.has(str(u.id)))
        seen.set(str(u.id), `${str(u.code)} · ${str(u.title)}`);
    }
    return [...seen.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [mine.data, all.data]);
  return { options, busy: (mine.busy && !mine.data) || (all.busy && !all.data) };
}

/** Courses a person may work in, with the unit each belongs to. */
export function useCourseList() {
  const mine = useGet<unknown>("/trainer-self/course-options");
  const all = useGet<unknown>("/courses");
  const options = useMemo(() => {
    const seen = new Map<string, { id: string; title: string; unitId: string }>();
    for (const c of asArr<Rec>(mine.data))
      seen.set(str(c.id), { id: str(c.id), title: str(c.title), unitId: str(rec(c.unit).id) });
    for (const c of asArr<Rec>(all.data))
      if (str(c.id) && !seen.has(str(c.id)))
        seen.set(str(c.id), {
          id: str(c.id),
          title: str(c.title),
          unitId: str(c.unitId ?? rec(c.unit).id),
        });
    return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [mine.data, all.data]);
  return {
    courses: options,
    options: options.map((c) => ({ id: c.id, label: c.title })),
    busy: (mine.busy && !mine.data) || (all.busy && !all.data),
  };
}

/** Assessments a person may work on, with the course each belongs to. Trainers see their own; office roles see the scheduled calendar. */
export function useAssessmentOptions() {
  const mine = useGet<unknown>("/trainer-self/course-options");
  const cal = useGet<unknown>("/exams/calendar");
  const options = useMemo(() => {
    const seen = new Map<
      string,
      { id: string; title: string; course: string; type: string; scheduledAt: string }
    >();
    for (const c of asArr<Rec>(mine.data)) {
      for (const a of asArr<Rec>(c.assessments))
        seen.set(str(a.id), {
          id: str(a.id),
          title: str(a.title),
          course: str(c.title),
          type: str(a.type),
          scheduledAt: "",
        });
    }
    for (const a of asArr<Rec>(cal.data)) {
      if (!str(a.id)) continue;
      const prev = seen.get(str(a.id));
      seen.set(str(a.id), {
        id: str(a.id),
        title: str(a.title),
        course: str(a.courseTitle) || prev?.course || "",
        type: str(a.type) || prev?.type || "",
        scheduledAt: str(a.scheduledAt),
      });
    }
    return [...seen.values()].sort((a, b) =>
      (a.course + a.title).localeCompare(b.course + b.title),
    );
  }, [mine.data, cal.data]);
  return {
    list: options,
    options: options.map((a) => ({
      id: a.id,
      label: `${a.course ? `${a.course} · ` : ""}${a.title}${a.type ? ` (${words(a.type).toLowerCase()})` : ""}`,
    })),
    busy: (mine.busy && !mine.data) || (cal.busy && !cal.data),
  };
}

/** A labelled select over a list of options that picks the first one when there is only a short list. */
export function Choose1({
  label,
  value,
  onChange,
  options,
  none = "Choose…",
  hint,
  wide,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Opt[];
  none?: string;
  hint?: string;
  wide?: boolean;
}) {
  const id = useId();
  return (
    <div className={wide ? "w-full" : "min-w-[14rem] flex-1"}>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <select
        id={id}
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{none}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Picks a unit and shows the screens for it; shows a plain message when no unit can be chosen. */
export function UnitScope({
  value,
  onChange,
  children,
  note,
}: {
  value: string;
  onChange: (v: string) => void;
  children: (unitId: string) => ReactNode;
  note?: string;
}) {
  const u = useUnitOptions();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/40 p-3">
        <Choose1
          label="Unit"
          value={value}
          onChange={onChange}
          options={u.options}
          none={u.busy ? "Loading units…" : "Choose a unit…"}
          hint={note}
        />
      </div>
      {value ? (
        children(value)
      ) : (
        <EmptyState
          title="Choose a unit"
          hint={
            u.options.length
              ? "Everything on this page is about one unit at a time."
              : "No units are available to this account."
          }
        />
      )}
    </div>
  );
}

/** Picks an assessment and shows the screens for it. */
export function AssessmentScope({
  value,
  onChange,
  children,
  note,
}: {
  value: string;
  onChange: (v: string) => void;
  children: (assessmentId: string) => ReactNode;
  note?: string;
}) {
  const a = useAssessmentOptions();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/40 p-3">
        <Choose1
          label="Assessment"
          value={value}
          onChange={onChange}
          options={a.options}
          none={a.busy ? "Loading assessments…" : "Choose an assessment…"}
          hint={note}
        />
      </div>
      {value ? (
        children(value)
      ) : (
        <EmptyState
          title="Choose an assessment"
          hint="Everything on this page is about one assessment at a time."
        />
      )}
    </div>
  );
}

/* ---------- reading ---------- */

const HIDE =
  /^(id|tokenHash|token|updatedAt|deletedAt|metadata|version|sortOrder|createdById|actorId)$|Id$|Ids$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** One value as a short readable string. */
export function plain(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number")
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (typeof v === "string")
    return ISO.test(v)
      ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
      : v;
  if (Array.isArray(v)) return v.length ? v.map(plain).join(", ") : "—";
  const o = rec(v);
  const name = o.name ?? o.title ?? o.fullName ?? o.label ?? o.email;
  return name !== undefined
    ? plain(name)
    : Object.entries(o)
        .filter(([k]) => !HIDE.test(k))
        .slice(0, 4)
        .map(([k, x]) => `${words(k.replace(/([A-Z])/g, " $1").toLowerCase())}: ${plain(x)}`)
        .join("; ");
}

/** A table of records from any route: it picks the readable columns, hides ids, and formats dates and yes/no values. */
export function AutoTable({
  rows,
  caption,
  skip = [],
  only,
  max = 7,
  actions,
  empty = "Nothing here yet.",
  heads,
}: {
  rows: Rec[];
  caption: string;
  skip?: string[];
  only?: string[];
  max?: number;
  actions?: (r: Rec) => ReactNode;
  empty?: string;
  heads?: Record<string, string>;
}) {
  const keys = useMemo(() => {
    if (only) return only;
    const seen: string[] = [];
    for (const r of rows.slice(0, 20))
      for (const [k, v] of Object.entries(r))
        if (
          !seen.includes(k) &&
          !HIDE.test(k) &&
          !skip.includes(k) &&
          v !== null &&
          v !== undefined &&
          v !== "" &&
          !(Array.isArray(v) && !v.length)
        )
          seen.push(k);
    return seen.slice(0, max);
  }, [rows, only, skip, max]);
  if (!rows.length) return <p className="text-sm text-ink/60">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink/55">
            {keys.map((k) => (
              <th key={k} scope="col" className="px-2 py-1.5 font-normal">
                {heads?.[k] ?? words(k.replace(/([A-Z])/g, " $1").toLowerCase())}
              </th>
            ))}
            {actions && <th scope="col" className="px-2 py-1.5" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={str(r.id) || i} className="border-b border-line/60 align-top">
              {keys.map((k) => (
                <td key={k} className="px-2 py-1.5">
                  {/status|state|outcome|severity|decision/i.test(k) && typeof r[k] === "string" ? (
                    <StatusPill status={String(r[k])} />
                  ) : (
                    plain(r[k])
                  )}
                </td>
              ))}
              {actions && (
                <td className="px-2 py-1.5 text-right">
                  <div className="flex flex-wrap justify-end gap-2">{actions(r)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One record as a two-column list of facts; nested objects are read as a short phrase. */
export function FactList({
  data,
  skip = [],
  title,
}: {
  data: unknown;
  skip?: string[];
  title?: string;
}) {
  const o = rec(data);
  const items = Object.entries(o).filter(
    ([k, v]) =>
      !HIDE.test(k) &&
      !skip.includes(k) &&
      v !== null &&
      v !== undefined &&
      v !== "" &&
      !(Array.isArray(v) && !v.length),
  );
  if (!items.length) return <p className="text-sm text-ink/60">Nothing to show.</p>;
  return (
    <div>
      {title && <p className="mb-1 text-sm font-medium">{title}</p>}
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {items.map(([k, v]) => (
          <div
            key={k}
            className="flex flex-wrap justify-between gap-2 border-b border-line/60 py-1"
          >
            <dt className="text-ink/60">{words(k.replace(/([A-Z])/g, " $1").toLowerCase())}</dt>
            <dd className="min-w-0 break-words text-right font-medium">{plain(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The first list found in a response, under any of the given names or anywhere inside it. */
export function rowsIn(d: unknown, ...names: string[]): Rec[] {
  if (Array.isArray(d)) return d.filter((x) => x && typeof x === "object") as Rec[];
  const o = rec(d);
  for (const n of names) if (Array.isArray(o[n])) return o[n] as Rec[];
  for (const v of Object.values(o))
    if (Array.isArray(v) && v.length && typeof v[0] === "object") return v as Rec[];
  return [];
}

/** A plain number out of a record under the first name that has one. */
export const nz = (r: Rec, ...keys: string[]): number => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return 0;
};
export const tx = (r: Rec, ...keys: string[]): string => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v) return v;
    if (typeof v === "number") return String(v);
  }
  return "";
};

/* ---------- forms ---------- */

export type Item = { id: string; label: string; hint?: string };
/** A yes/no answer for every item on a checklist. Items left unanswered stay undefined so the caller can say what is missing. */
export function YesNoList({
  legend,
  items,
  value,
  onChange,
  hint,
  yes = "Yes",
  no = "No",
}: {
  legend: string;
  items: Item[];
  value: Record<string, boolean | undefined>;
  onChange: (v: Record<string, boolean | undefined>) => void;
  hint?: string;
  yes?: string;
  no?: string;
}) {
  const base = useId();
  const set = (id: string, v: boolean) => onChange({ ...value, [id]: v });
  const left = items.filter((i) => value[i.id] === undefined).length;
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <ul className="space-y-1">
        {items.map((it) => (
          <li
            key={it.id}
            className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              {it.label}
              {it.hint && <span className="block text-xs text-ink/60">{it.hint}</span>}
            </span>
            <span className="flex gap-3" role="radiogroup" aria-label={it.label}>
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`${base}-${it.id}`}
                  checked={value[it.id] === true}
                  onChange={() => set(it.id, true)}
                />
                {yes}
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`${base}-${it.id}`}
                  checked={value[it.id] === false}
                  onChange={() => set(it.id, false)}
                />
                {no}
              </label>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink/60">
        {left ? `${left} still to answer.` : "Every item answered."}
      </p>
    </fieldset>
  );
}

/** Every item answered, as a plain record, or null while some are missing. */
export function fullAnswers(
  items: Item[],
  v: Record<string, boolean | undefined>,
): Record<string, boolean> | null {
  const out: Record<string, boolean> = {};
  for (const i of items) {
    if (v[i.id] === undefined) return null;
    out[i.id] = v[i.id] as boolean;
  }
  return out;
}

/** Turns an identifier such as "no_cultural_bias" into a sentence start: "No cultural bias". */
export const nice = (s: string) => words(s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());

/** Splits a block of text into trimmed, non-empty lines. */
export const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
export const tags = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const intOr = (s: string, d: number | null = null): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? Math.round(n) : d;
};
export const realOr = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};
/** A date-time box value to an ISO stamp, or null when empty. */
export const iso = (local: string) => (local ? new Date(local).toISOString() : null);
/** An ISO stamp as the value a date-time box expects. */
export const local = (v?: string | null) => {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
/** A plain date box value (YYYY-MM-DD) as an ISO stamp at the start of that day. */
export const dayIso = (v: string) => (v ? new Date(`${v}T00:00:00`).toISOString() : null);
export const inDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/* ---------- files ---------- */

/** Saves text as a file in the browser. */
export function saveText(name: string, text: string, type = "text/plain;charset=utf-8") {
  openOrDownloadBlob(new Blob([text], { type }), name);
}

/** Asks a POST route for a file and saves it. */
export async function postDownload(
  path: string,
  body: unknown,
  fallbackName: string,
): Promise<void> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as Rec;
    throw new Error(str(j.message) || "The file could not be made.");
  }
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = /filename="?([^";]+)"?/i.exec(cd);
  openOrDownloadBlob(await res.blob(), m?.[1] ?? fallbackName);
}

/** Reads a chosen text file in the browser and hands its text on. Nothing is sent until the person presses a button. */
export function TextFile({
  label,
  accept = ".csv,.txt,.json",
  onText,
  hint,
}: {
  label: string;
  accept?: string;
  onText: (text: string, name: string) => void;
  hint?: string;
}) {
  const id = useId();
  const [name, setName] = useState("");
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        type="file"
        accept={accept}
        className="mt-1 block w-full text-sm"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setName(f.name);
          onText(await f.text(), f.name);
          e.target.value = "";
        }}
      />
      {name && <p className="mt-1 text-xs text-ink/60">Read: {name}</p>}
    </div>
  );
}

/* ---------- small display pieces ---------- */

/** A small status dot with words, for pass and fail results. */
export function Result({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return <Badge tone={ok ? "ok" : "danger"}>{ok ? yes : no}</Badge>;
}

/** A labelled block with a quiet frame, for one job on a screen. */
export function Pane({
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

/** Buttons in a row. */
export function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

/** A button that runs one request and shows what came back. */
export function Fire({
  label,
  onRun,
  busy,
  quiet,
  danger,
}: {
  label: string;
  onRun: () => void;
  busy?: boolean;
  quiet?: boolean;
  danger?: boolean;
}) {
  return (
    <Go onClick={onRun} busy={busy} quiet={quiet} danger={danger}>
      {label}
    </Go>
  );
}

/** Counts of items by a status word, as chips. */
export function StatusCounts({ rows, field = "status" }: { rows: Rec[]; field?: string }) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(tx(r, field) || "other", (m.get(tx(r, field) || "other") ?? 0) + 1);
  if (!m.size) return null;
  return (
    <ul className="flex flex-wrap gap-2 text-xs">
      {[...m.entries()].map(([k, n]) => (
        <li key={k}>
          <Badge tone={toneOf(k)}>
            {words(k)}: {n}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/** The number of days between now and a date; negative when it has passed. */
export const daysTo = (v: unknown): number | null => {
  if (typeof v !== "string" || !v) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : Math.round((t - Date.now()) / 86_400_000);
};
