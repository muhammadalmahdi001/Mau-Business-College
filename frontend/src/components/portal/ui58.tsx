// A58 — shared pieces for the batch 58 screens (security centre, access desk, privacy centre and office, notification preferences, message studio, delivery desk).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui56 (Card, Field, Check, useCall) and ui57 (rec, str, num, asArr, Toggle, DataTable ...).
// Nothing here asks a person for an id: people are found by name, e-mail or number, and every list is shown as readable rows, strips, matrices or cards.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { apiFetch } from "../../lib/api";
import { Chip } from "./ui56";
import { asArr, clip, first, label, str, type Rec } from "./ui57";

/* ---------- people ---------- */
export type Person = { id: string; email: string; role: string; label: string; active: boolean };

/** Reads the people list once per page (staff roles only). When the role may not read it, `ok` is false and screens fall back to a plain box. */
export function useDirectory() {
  const [people, setPeople] = useState<Person[]>([]);
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<unknown>("/users")
      .then((d) => {
        if (!live) return;
        const rows = asArr<Rec>(d, "items", "users", "rows").map((u) => {
          const num = first(
            rec1(u.student).studentNumber,
            rec1(u.trainer).staffNumber,
            rec1(u.staff).staffNumber,
          );
          return {
            id: str(u.id),
            email: str(u.email),
            role: str(u.role),
            active: u.isActive !== false,
            label: `${str(u.email)}${num ? ` · ${num}` : ""} · ${label(str(u.role)).toLowerCase()}`,
          };
        });
        setPeople(rows.filter((p) => p.id));
        setOk(true);
      })
      .catch(() => live && setOk(false));
    return () => {
      live = false;
    };
  }, []);
  return { people, ok };
}
const rec1 = (v: unknown): Rec =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};

/** Finds a person by typing part of their e-mail, number or role. Shows at most eight matches. */
export function PersonPicker({
  labelText,
  value,
  onChange,
  people,
  ok,
  hint,
  roles,
}: {
  labelText: string;
  value: string;
  onChange: (id: string) => void;
  people: Person[];
  ok: boolean | null;
  hint?: string;
  roles?: string[];
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const chosen = people.find((p) => p.id === value);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pool = roles ? people.filter((p) => roles.includes(p.role)) : people;
    if (!s) return pool.slice(0, 8);
    return pool.filter((p) => p.label.toLowerCase().includes(s)).slice(0, 8);
  }, [q, people, roles]);
  if (ok === false) {
    return (
      <div>
        <label htmlFor={id} className="block text-sm font-medium">
          {labelText}
        </label>
        <p className="text-xs text-ink/60">
          {hint ?? "The people list is not open to your role. Paste the account id instead."}
        </p>
        <input
          id={id}
          className="input mt-1 w-full"
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
        />
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {labelText}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      {chosen ? (
        <div className="mt-1 flex items-center justify-between gap-2 border border-line bg-cream/60 px-3 py-2 text-sm">
          <span className="min-w-0 truncate">{chosen.label}</span>
          <button type="button" className="shrink-0 text-xs underline" onClick={() => onChange("")}>
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            id={id}
            className="input mt-1 w-full"
            placeholder={ok === null ? "Loading people…" : "Type an e-mail, number or role"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={ok === null}
            autoComplete="off"
          />
          {ok && (
            <ul className="mt-1 max-h-52 divide-y divide-line overflow-auto border border-line bg-white text-sm">
              {matches.length === 0 && <li className="px-3 py-2 text-ink/60">No one matches.</li>}
              {matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="block min-h-[40px] w-full px-3 py-2 text-left hover:bg-cream"
                    onClick={() => {
                      onChange(p.id);
                      setQ("");
                    }}
                  >
                    {p.label}
                    {!p.active && <span className="ml-2 text-xs text-red-700">inactive</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** A short lookup so a row that holds only a user id can still show a name. */
export function nameOf(people: Person[], id: string): string {
  const p = people.find((x) => x.id === id);
  return p ? p.email : id ? `${id.slice(0, 8)}…` : "—";
}

/* ---------- one-time codes ---------- */
/** Six boxes for an authenticator or phone code. Digits only; pasting a whole code works. */
export function CodeInput({
  labelText,
  value,
  onChange,
  length = 6,
  hint,
}: {
  labelText: string;
  value: string;
  onChange: (v: string) => void;
  length?: number;
  hint?: string;
}) {
  const id = useId();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const cells = Array.from({ length }, (_, i) => value[i] ?? "");
  const put = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      const next = value.slice(0, i) + value.slice(i + 1);
      onChange(next);
      return;
    }
    const next = (value.slice(0, i) + digits + value.slice(i + 1)).slice(0, length);
    onChange(next);
    const to = Math.min(length - 1, i + digits.length);
    refs.current[to]?.focus();
  };
  return (
    <fieldset>
      <legend id={`${id}-l`} className="block text-sm font-medium">
        {labelText}
      </legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 flex gap-1.5" role="group" aria-labelledby={`${id}-l`}>
        {cells.map((c, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            maxLength={length}
            aria-label={`Digit ${i + 1} of ${length}`}
            className="input h-11 w-10 text-center text-lg tabular-nums"
            value={c}
            onChange={(e) => put(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !c && i > 0) refs.current[i - 1]?.focus();
              if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
              if (e.key === "ArrowRight" && i < length - 1) refs.current[i + 1]?.focus();
            }}
            onPaste={(e) => {
              const t = e.clipboardData.getData("text").replace(/\D/g, "");
              if (t) {
                e.preventDefault();
                onChange(t.slice(0, length));
                refs.current[Math.min(length - 1, t.length)]?.focus();
              }
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

/* ---------- copy and reveal ---------- */
export function CopyButton({ text, labelText = "Copy" }: { text: string; labelText?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="text-xs underline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? "Copied" : labelText}
    </button>
  );
}

/** A secret shown only after a person asks to see it, with a copy button. Never stored in the page address or in this browser. */
export function Secret({ value, labelText }: { value: string; labelText: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="border border-line bg-cream/60 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{labelText}</span>
        <span className="flex items-center gap-3">
          <button type="button" className="text-xs underline" onClick={() => setShow(!show)}>
            {show ? "Hide" : "Show"}
          </button>
          {show && <CopyButton text={value} />}
        </span>
      </div>
      <p className="mt-1 break-all font-mono text-base tracking-wider">
        {show ? value : "•".repeat(Math.min(24, Math.max(8, value.length)))}
      </p>
    </div>
  );
}

/* ---------- time ---------- */
/** A 24-hour strip. Hours inside the window are shaded; wraps over midnight (21 to 7). */
export function HourStrip({
  start,
  end,
  labelText,
  now,
}: {
  start: number;
  end: number;
  labelText: string;
  now?: number;
}) {
  const inside = (h: number) =>
    start === end ? false : start < end ? h >= start && h < end : h >= start || h < end;
  return (
    <figure>
      <div
        role="img"
        aria-label={`${labelText}: quiet from ${hourText(start)} to ${hourText(end)}`}
        className="flex h-6 w-full overflow-hidden border border-line"
      >
        {Array.from({ length: 24 }, (_, h) => (
          <div
            key={h}
            title={hourText(h)}
            className={`flex-1 ${inside(h) ? "bg-navy/70" : "bg-white"} ${now === h ? "outline outline-2 -outline-offset-2 outline-gold" : ""}`}
          />
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between text-[11px] text-ink/55">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </figcaption>
    </figure>
  );
}
export const hourText = (h: number) => `${String(((h % 24) + 24) % 24).padStart(2, "0")}:00`;

/** Hours between two clock hours going forward, for "quiet for 10 hours". */
export const hoursBetween = (start: number, end: number) =>
  (end - start + 24) % 24 || (start === end ? 0 : 24);

export const localHourNow = (offsetMinutes: number, now = Date.now()) =>
  new Date(now + offsetMinutes * 60000 + new Date().getTimezoneOffset() * 60000).getHours();

/* ---------- matrix of on/off choices ---------- */
/** Rows × columns of switches, for consent by channel and category. */
export function ChoiceMatrix({
  rows,
  cols,
  value,
  onToggle,
  busy,
  caption,
}: {
  rows: { id: string; label: string; hint?: string }[];
  cols: { id: string; label: string }[];
  value: (row: string, col: string) => boolean | null;
  onToggle: (row: string, col: string, next: boolean) => void;
  busy?: boolean;
  caption: string;
}) {
  const sw = (r: { id: string; label: string }, c: { id: string; label: string }) => {
    const v = value(r.id, c.id);
    return (
      <button
        type="button"
        role="switch"
        aria-checked={v === true}
        aria-label={`${r.label} by ${c.label}`}
        disabled={busy}
        onClick={() => onToggle(r.id, c.id, v !== true)}
        className={`h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50 ${v === true ? "border-navy bg-navy" : v === false ? "border-line bg-cream" : "border-dashed border-line bg-white"}`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-white shadow transition-all ${v === true ? "ml-6" : "ml-1"}`}
        />
      </button>
    );
  };
  return (
    <div>
      {/* Small screens: one card per kind of message, with a labelled switch for each channel. */}
      <ul className="divide-y divide-line border border-line sm:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={r.id} className="p-3">
            <p className="text-sm font-medium">{r.label}</p>
            {r.hint && <p className="text-xs text-ink/55">{r.hint}</p>}
            <div className="mt-2 grid grid-cols-3 gap-2">
              {cols.map((c) => (
                <div key={c.id} className="flex flex-col items-center gap-1 text-xs text-ink/70">
                  {sw(r, c)}
                  <span>{c.label}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {/* Wider screens: a table. */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink/55">
              <th scope="col" className="py-2 pr-2 font-medium">
                Kind of message
              </th>
              {cols.map((c) => (
                <th key={c.id} scope="col" className="px-2 py-2 text-center font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line/70">
                <th scope="row" className="py-2 pr-2 text-left font-normal">
                  {r.label}
                  {r.hint && <span className="block text-xs text-ink/55">{r.hint}</span>}
                </th>
                {cols.map((c) => (
                  <td key={c.id} className="px-2 py-2 text-center">
                    {sw(r, c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- multi-choice chips with a label ---------- */
export function ChipGroup({
  labelText,
  options,
  value,
  onChange,
  hint,
}: {
  labelText: string;
  options: { id: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  hint?: string;
}) {
  return (
    <fieldset>
      <legend className="block text-sm font-medium">{labelText}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((o) => (
          <Chip
            key={o.id}
            on={value.includes(o.id)}
            onClick={() =>
              onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])
            }
          >
            {o.label}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
}

/* ---------- select ---------- */
export function Choose({
  labelText,
  value,
  onChange,
  options,
  hint,
  none,
}: {
  labelText: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
  hint?: string;
  none?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {labelText}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <select
        id={id}
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {none !== undefined && <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ---------- an activity list ---------- */
export type Event = {
  id: string;
  at?: string | null;
  title: string;
  note?: ReactNode;
  tone?: "ok" | "warn" | "danger" | "neutral";
};
export function Timeline({
  items,
  empty = "Nothing has happened yet.",
}: {
  items: Event[];
  empty?: string;
}) {
  if (!items.length) return <p className="text-sm text-ink/60">{empty}</p>;
  const dot = {
    ok: "bg-forest",
    warn: "bg-gold",
    danger: "bg-red-600",
    neutral: "bg-ink/30",
  } as const;
  return (
    <ol className="space-y-3">
      {items.map((e) => (
        <li key={e.id} className="flex gap-3">
          <span
            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dot[e.tone ?? "neutral"]}`}
          />
          <div className="min-w-0">
            <p className="text-sm">
              <span className="font-medium">{e.title}</span>
              {e.at && (
                <span className="ml-2 text-xs text-ink/55">
                  {new Date(e.at).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              )}
            </p>
            {e.note && <div className="text-xs text-ink/70">{e.note}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ---------- passwords ---------- */
export type PasswordRules = {
  minLength: number;
  minClasses: number;
  maxAgeDays: number;
  blockReuse: number;
};
export const classesIn = (pw: string) =>
  [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
export function passwordProblems(pw: string, rules: PasswordRules): string[] {
  const out: string[] = [];
  if (pw.length < rules.minLength)
    out.push(`At least ${rules.minLength} characters (now ${pw.length}).`);
  if (classesIn(pw) < rules.minClasses)
    out.push(
      `Mix at least ${rules.minClasses} of: lower case, upper case, digits, symbols (now ${classesIn(pw)}).`,
    );
  return out;
}

/* ---------- list text ---------- */
export const listText = (v: unknown, sep = ", "): string =>
  Array.isArray(v)
    ? v
        .map((x) => str(x))
        .filter(Boolean)
        .join(sep)
    : str(v);
export const shortId = (v: unknown) => clip(str(v), 10);

/** Turns a set of keys into a readable sentence, "profile, grades and attendance". */
export const andList = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

/* ---------- status dot ---------- */
export function Dot({ tone, text }: { tone: "ok" | "warn" | "danger" | "neutral"; text: string }) {
  const c = {
    ok: "bg-forest",
    warn: "bg-gold",
    danger: "bg-red-600",
    neutral: "bg-ink/30",
  } as const;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${c[tone]}`} aria-hidden="true" />
      {text}
    </span>
  );
}

/** A coloured explanation block with a leading heading, used for "what this means for you". */
export function Explain({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="border-l-4 border-navy/40 bg-cream/60 p-3 text-sm">
      <p className="font-medium">{title}</p>
      <div className="mt-0.5 text-ink/75">{children}</div>
    </aside>
  );
}
