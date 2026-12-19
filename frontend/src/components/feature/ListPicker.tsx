// A52 — list fields without typing IDs. File lists (assetIds, fileAssetIds, evidenceIds) take uploads; id lists (lessonIds, questionIds, userIds, courseIds) take choices from a picker.
// The stored value stays what the form already sent: one id per line.
import { useEffect, useState } from "react";
import { uploadFileTo } from "../../lib/api";
import { load, type Opt } from "./EntityPicker";

export type ListKind = "files" | "lesson" | "question" | "user" | "course";
/** Which list fields get a picker; every other list stays a plain box. */
export function listKind(name: string): ListKind | null {
  if (/^(assetIds|fileAssetIds|evidenceIds|mediaAssetIds)$/.test(name)) return "files";
  if (name === "lessonIds") return "lesson";
  if (name === "questionIds") return "question";
  if (name === "userIds" || name === "memberIds") return "user";
  if (name === "courseIds") return "course";
  return null;
}
const ids = (v: string) =>
  v
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

function Chips({
  items,
  label,
  remove,
}: {
  items: { id: string; label: string }[];
  label: string;
  remove: (id: string) => void;
}) {
  return items.length === 0 ? null : (
    <ul className="flex flex-wrap gap-1" aria-label={label}>
      {items.map((i) => (
        <li
          key={i.id}
          className="flex items-center gap-1 border border-line bg-cream px-2 py-0.5 text-xs"
        >
          {i.label}
          <button
            type="button"
            className="text-red-800"
            aria-label={`Remove ${i.label}`}
            onClick={() => remove(i.id)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function ListPicker({
  kind,
  p,
  v,
  set,
  uploadTo,
  accept,
}: {
  kind: ListKind;
  p: Record<string, unknown>;
  v: string;
  set: (v: string) => void;
  uploadTo?: string;
  accept?: string;
}) {
  const [opts, setOpts] = useState<Opt[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [find, setFind] = useState("");
  useEffect(() => {
    if (kind === "files") return;
    let live = true;
    void load(kind).then((o) => live && setOpts(o));
    return () => {
      live = false;
    };
  }, [kind]);
  const cur = ids(v);
  const add = (id: string) => id && !cur.includes(id) && set([...cur, id].join("\n"));
  const remove = (id: string) => set(cur.filter((x) => x !== id).join("\n"));
  if (kind === "files") {
    const up = async (file?: File) => {
      if (!file) return;
      setErr("");
      setPct(0);
      try {
        const r = await uploadFileTo(uploadTo ?? "/competency/evidence/files", file, setPct);
        setNames((n) => ({ ...n, [r.id]: r.name ?? file.name }));
        add(r.id);
      } catch (e) {
        setErr((e as Error).message || "The file could not be uploaded.");
      } finally {
        setPct(null);
      }
    };
    return (
      <div className="space-y-1">
        <input
          {...p}
          type="file"
          accept={accept}
          className="block w-full text-sm"
          onChange={(e) => {
            void up(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {pct !== null && (
          <div
            className="h-2 w-full bg-cream"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Upload progress"
          >
            <div className="h-2 bg-navy" style={{ width: `${pct}%` }} />
          </div>
        )}
        <Chips
          label="Attached files"
          items={cur.map((id) => ({ id, label: names[id] ?? "Attached file" }))}
          remove={remove}
        />
        {err && (
          <p role="alert" className="text-xs text-red-700">
            {err}
          </p>
        )}
        <p className="text-xs text-ink/55">Choose a file to add it. Add as many as you need.</p>
      </div>
    );
  }
  if (!opts?.length)
    return (
      <textarea
        {...p}
        rows={3}
        className="input"
        placeholder={
          opts === null
            ? "Loading the list…"
            : "Paste IDs, one per line (the list could not be loaded)"
        }
        value={v}
        onChange={(e) => set(e.target.value)}
      />
    );
  const q = find.trim().toLowerCase();
  const rest = opts.filter((o) => !cur.includes(o.id) && (!q || o.label.toLowerCase().includes(q)));
  return (
    <div className="space-y-1">
      <Chips
        label="Chosen"
        items={cur.map((id) => ({ id, label: opts.find((o) => o.id === id)?.label ?? id }))}
        remove={remove}
      />
      {opts.length > 10 && (
        <input
          type="search"
          className="input w-full"
          aria-label="Search the list"
          placeholder="Type to narrow the list"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      )}
      <select {...p} className="input w-full" value="" onChange={(e) => add(e.target.value)}>
        <option value="">{cur.length ? "Add another…" : "Choose…"}</option>
        {rest.slice(0, 300).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
