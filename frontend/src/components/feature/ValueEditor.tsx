// A51 — replaces typed JSON. People add fields, items and values with buttons; the page keeps the JSON text underneath so the request code is unchanged.
// Staff can still switch to the raw text ("Edit as text"); students and trainers never see it.
import { useMemo, useState } from "react";
import { humanKey } from "../../lib/workspace-render";

type V = string | number | boolean | null | V[] | { [k: string]: V };
type Kind = "text" | "number" | "yes/no" | "list" | "group";
const kindOf = (v: V): Kind =>
  Array.isArray(v)
    ? "list"
    : v === null
      ? "text"
      : typeof v === "object"
        ? "group"
        : typeof v === "number"
          ? "number"
          : typeof v === "boolean"
            ? "yes/no"
            : "text";
const blank = (k: Kind): V =>
  k === "list" ? [] : k === "group" ? {} : k === "number" ? 0 : k === "yes/no" ? false : "";

function Node({
  v,
  onChange,
  label,
  depth,
}: {
  v: V;
  onChange: (n: V) => void;
  label: string;
  depth: number;
}) {
  const kind = kindOf(v);
  if (kind === "group") {
    const o = v as { [k: string]: V };
    const entries = Object.entries(o);
    return (
      <div className={depth ? "border-l-2 border-line pl-3" : ""}>
        {entries.length === 0 && <p className="text-xs text-ink/55">No fields yet.</p>}
        {entries.map(([k, val]) => (
          <div key={k} className="mb-2 flex flex-wrap items-start gap-2">
            <label className="w-40 shrink-0 text-sm">
              <span className="sr-only">Name of field</span>
              <input
                className="input w-full"
                aria-label={`Name of ${label} field`}
                defaultValue={k}
                onBlur={(e) => {
                  const nk = e.target.value.trim();
                  if (!nk || nk === k) return;
                  const n: { [k: string]: V } = {};
                  for (const [a, b] of entries) n[a === k ? nk : a] = b;
                  onChange(n);
                }}
              />
            </label>
            <div className="min-w-[10rem] flex-1">
              <Node
                v={val}
                label={humanKey(k)}
                depth={depth + 1}
                onChange={(nv) => onChange({ ...o, [k]: nv })}
              />
            </div>
            <button
              type="button"
              className="text-sm text-red-800 underline"
              aria-label={`Remove ${k}`}
              onClick={() => {
                const n = { ...o };
                delete n[k];
                onChange(n);
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-sm text-navy underline"
          onClick={() => {
            let i = entries.length + 1;
            while (`field${i}` in o) i++;
            onChange({ ...o, [`field${i}`]: "" });
          }}
        >
          Add a field
        </button>
      </div>
    );
  }
  if (kind === "list") {
    const a = v as V[];
    return (
      <div className={depth ? "border-l-2 border-line pl-3" : ""}>
        {a.length === 0 && <p className="text-xs text-ink/55">No items yet.</p>}
        {a.map((item, i) => (
          <div key={i} className="mb-2 flex flex-wrap items-start gap-2">
            <span className="mt-2 w-6 text-xs text-ink/55">{i + 1}.</span>
            <div className="min-w-[10rem] flex-1">
              <Node
                v={item}
                label={`${label} ${i + 1}`}
                depth={depth + 1}
                onChange={(nv) => onChange(a.map((x, j) => (j === i ? nv : x)))}
              />
            </div>
            <button
              type="button"
              className="text-sm text-red-800 underline"
              aria-label={`Remove item ${i + 1}`}
              onClick={() => onChange(a.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex gap-3 text-sm">
          <button
            type="button"
            className="text-navy underline"
            onClick={() => onChange([...a, a.length ? blank(kindOf(a[a.length - 1])) : ""])}
          >
            Add an item
          </button>
          <button
            type="button"
            className="text-navy underline"
            onClick={() => onChange([...a, {}])}
          >
            Add a group of fields
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {kind === "yes/no" ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={v === true}
            onChange={(e) => onChange(e.target.checked)}
            aria-label={label}
          />{" "}
          Yes
        </label>
      ) : kind === "number" ? (
        <input
          className="input w-32"
          type="number"
          step="any"
          aria-label={label}
          value={String(v)}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        />
      ) : (
        <input
          className="input min-w-[10rem] flex-1"
          type="text"
          aria-label={label}
          value={v === null ? "" : String(v)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <select
        className="input w-28 text-xs"
        aria-label={`Kind of value for ${label}`}
        value={kind}
        onChange={(e) => onChange(blank(e.target.value as Kind))}
      >
        {(["text", "number", "yes/no", "list", "group"] as Kind[]).map((k) => (
          <option key={k} value={k}>
            {k === "group" ? "group of fields" : k}
          </option>
        ))}
      </select>
    </div>
  );
}

function parse(text: string, expectList: boolean): V {
  const t = text.trim();
  if (!t) return expectList ? [] : {};
  try {
    return JSON.parse(t) as V;
  } catch {
    return expectList ? [] : {};
  }
}

/** `text` is the JSON string kept in the form; `onText` receives the new JSON string. `allowRaw` is true for staff only. */
export default function ValueEditor({
  text,
  onText,
  expectList,
  allowRaw,
  id,
}: {
  text: string;
  onText: (t: string) => void;
  expectList: boolean;
  allowRaw: boolean;
  id: string;
}) {
  const [raw, setRaw] = useState(false);
  const value = useMemo(() => parse(text, expectList), [text, expectList]);
  if (raw && allowRaw)
    return (
      <div>
        <textarea
          id={id}
          rows={5}
          className="input font-mono text-xs"
          value={text}
          onChange={(e) => onText(e.target.value)}
        />
        <button
          type="button"
          className="mt-1 text-sm text-navy underline"
          onClick={() => setRaw(false)}
        >
          Back to the form
        </button>
      </div>
    );
  return (
    <div className="space-y-2 border border-line bg-white p-3" role="group" aria-label="Details">
      <Node v={value} label="value" depth={0} onChange={(nv) => onText(JSON.stringify(nv))} />
      {allowRaw && (
        <button
          type="button"
          className="text-xs text-ink/60 underline"
          onClick={() => setRaw(true)}
        >
          Edit as text (advanced)
        </button>
      )}
    </div>
  );
}
