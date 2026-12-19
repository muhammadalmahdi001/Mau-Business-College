import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

export type Subject = { id: string; label: string };

/** A18 — find a programme, unit, course, assessment or requirement by words instead of pasting an id. */
export default function SubjectPicker({
  type,
  value,
  onChange,
  label,
}: {
  type: string;
  value: string;
  onChange: (id: string, label: string) => void;
  label: string;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Subject[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      apiFetch<Subject[]>(
        `/quality-reviews/subjects?type=${encodeURIComponent(type)}&q=${encodeURIComponent(q)}`,
      )
        .then((r) => {
          if (live) setItems(r);
        })
        .catch(() => {
          if (live) setItems([]);
        })
        .finally(() => {
          if (live) setBusy(false);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [type, q]);
  return (
    <div className="grid gap-1">
      <input
        className="input"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`Search ${label}`}
        aria-label={`Search ${label}`}
      />
      <select
        className="input"
        value={value}
        onChange={(e) =>
          onChange(e.target.value, items.find((i) => i.id === e.target.value)?.label ?? "")
        }
        aria-label={label}
      >
        <option value="">
          {busy ? "Searching…" : items.length ? `Choose ${label}…` : "Nothing found"}
        </option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
    </div>
  );
}
