// A52 — shared pieces for the A52 hand-built screens (student integrity, support, submission help, certificates; trainer desks; staff casework).
// Builds on ui51 (useGet, Loaded, Tabs, useAction, Row). Nothing here asks a person for an ID or for JSON.
import { useId, useState, type ReactNode } from "react";
import { Badge } from "./Primitives";
import { EmptyState } from "./StateViews";
import { day, when, words } from "./ui51";
import { uploadFileTo } from "../../lib/api";

export type Rec = Record<string, unknown>;
export const asRows = (d: unknown, key?: string): Rec[] => {
  const v = key && d && typeof d === "object" && !Array.isArray(d) ? (d as Rec)[key] : d;
  return Array.isArray(v) ? (v as Rec[]) : [];
};

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const HEAD = [
  "title",
  "name",
  "topic",
  "subject",
  "course",
  "courseTitle",
  "assignmentTitle",
  "category",
  "kind",
  "type",
  "barrier",
  "need",
  "needDescription",
  "reason",
  "description",
];
const BADGE = ["status", "state", "outcome", "urgency", "severity", "decision"];
/** Fields a person never needs to read: ids, hashes and bookkeeping. */
const HIDDEN = /^(id|tokenHash|token|updatedAt|deletedAt|metadata|version|sortOrder)$|Id$|Ids$/;
export function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string") return ISO.test(v) ? when(v) : v;
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.length ? v.map(show).join(", ") : "—";
  if (typeof v === "object") {
    const o = v as Rec;
    const n = o.name ?? o.title ?? o.fullName ?? o.label;
    return n !== undefined
      ? show(n)
      : Object.entries(o)
          .filter(([k]) => !HIDDEN.test(k))
          .map(([k, x]) => `${words(k)}: ${show(x)}`)
          .join("; ");
  }
  return String(v);
}
const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  /approved|upheld|resolved|complete|closed|accepted|granted|in_place|done|active/i.test(s)
    ? "ok"
    : /reject|denied|dismissed|revoked|withdrawn|failed|breach|urgent|critical|high/i.test(s)
      ? "danger"
      : /pending|open|requested|review|waiting|scheduled|offered|medium/i.test(s)
        ? "warn"
        : "neutral";

/** A list of records from any route, as readable cards. Heading and badge are picked from common field names; ids are hidden. */
export function Records({
  rows,
  actions,
  skip = [],
  empty,
  headKeys,
}: {
  rows: Rec[];
  actions?: (r: Rec) => ReactNode;
  skip?: string[];
  empty?: ReactNode;
  headKeys?: string[];
}) {
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return (
    <ul className="space-y-2">
      {rows.map((r, i) => {
        const hk = (headKeys ?? HEAD).find((k) => typeof r[k] === "string" && r[k]) as
          | string
          | undefined;
        const bk = BADGE.find((k) => typeof r[k] === "string" && r[k]) as string | undefined;
        const rest = Object.entries(r).filter(
          ([k, v]) =>
            k !== hk &&
            k !== bk &&
            !HIDDEN.test(k) &&
            !skip.includes(k) &&
            v !== null &&
            v !== undefined &&
            v !== "" &&
            !(Array.isArray(v) && v.length === 0),
        );
        return (
          <li key={String(r.id ?? i)} className="border border-line p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="font-medium">{hk ? show(r[hk]) : `Item ${i + 1}`}</span>
              {bk && <Badge tone={tone(String(r[bk]))}>{words(String(r[bk]))}</Badge>}
            </div>
            {rest.length > 0 && (
              <dl className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                {rest.slice(0, 10).map(([k, v]) => (
                  <div key={k} className="flex gap-1">
                    <dt className="text-ink/60">
                      {words(k.replace(/([A-Z])/g, " $1").toLowerCase())}:
                    </dt>
                    <dd className="min-w-0 break-words">{show(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions(r)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** One object (a status, a deadline check, a summary) as a short list of facts. */
export function Facts({ data, skip = [] }: { data: unknown; skip?: string[] }) {
  if (!data || typeof data !== "object") return <p className="text-sm text-ink/70">{show(data)}</p>;
  const e = Object.entries(data as Rec).filter(
    ([k, v]) => !HIDDEN.test(k) && !skip.includes(k) && v !== null && v !== undefined && v !== "",
  );
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
      {e.map(([k, v]) => (
        <div key={k} className="flex gap-1">
          <dt className="text-ink/60">{words(k.replace(/([A-Z])/g, " $1").toLowerCase())}:</dt>
          <dd className="min-w-0 break-words">{show(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export type Opt = { id: string; label: string };
export function Pick({
  label,
  value,
  onChange,
  options,
  none = "Choose…",
  hint,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Opt[];
  none?: string;
  hint?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <select
        id={id}
        required={required}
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

export type Uploaded = {
  id: string;
  name?: string;
  url?: string;
  mimeType?: string;
  sizeBytes?: number;
};
/** Uploads one file and hands back what the server stored. Students use ?purpose=support (the only upload route they may call). */
export function FileUpload({
  label,
  accept,
  path = "/media/upload?purpose=support",
  onDone,
  hint,
}: {
  label: string;
  accept?: string;
  path?: string;
  onDone: (f: Uploaded, file: File) => void;
  hint?: string;
}) {
  const id = useId();
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  async function pick(file?: File) {
    if (!file) return;
    setErr("");
    setPct(0);
    setName("");
    try {
      const up = (await uploadFileTo(path, file, setPct)) as unknown as Uploaded;
      setName(up.name ?? file.name);
      onDone(up, file);
    } catch (e) {
      setErr((e as Error).message || "The file could not be uploaded.");
    } finally {
      setPct(null);
    }
  }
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
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {pct !== null && (
        <div
          className="mt-1 h-2 w-full bg-cream"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Upload progress"
        >
          <div className="h-2 bg-navy" style={{ width: `${pct}%` }} />
        </div>
      )}
      {name && pct === null && (
        <p role="status" className="mt-1 text-xs text-green-800">
          Uploaded: {name}
        </p>
      )}
      {err && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

/** Length of an audio or video file in whole seconds, read in the browser. Resolves 0 when the browser cannot tell. */
export function mediaSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(file.type.startsWith("video") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const done = (n: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(0);
    el.src = url;
  });
}

export const localToIso = (v: string) => (v ? new Date(v).toISOString() : "");
export { day, when, words };

/** Options from a route that returns a list of strings or of small objects ({id|key|kind|barrier|value, label|name}). */
export function toOpts(d: unknown, key?: string): Opt[] {
  const v = key && d && typeof d === "object" && !Array.isArray(d) ? (d as Rec)[key] : d;
  if (!Array.isArray(v)) return [];
  return (v as unknown[])
    .map((k) => {
      if (typeof k === "string") return { id: k, label: words(k) };
      const o = k as Rec;
      const id = String(o.id ?? o.key ?? o.kind ?? o.barrier ?? o.value ?? o.code ?? "");
      return { id, label: String(o.label ?? o.name ?? o.title ?? words(id)) };
    })
    .filter((o) => o.id);
}
export const OPTS = (xs: readonly string[]): Opt[] => xs.map((x) => ({ id: x, label: words(x) }));
