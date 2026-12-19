// B2 HR — shared types and the staff picker. Nothing here asks a person for an id: people are found by name or e-mail.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { SearchBox } from "../ui56";
import { Empty, Hint, useDebounced } from "../ui57";

export type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string | null;
  title: string | null;
};
export const ROLE_WORDS = (r: string) =>
  r
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
export const LEAVE_TYPE_OPTIONS = [
  { id: "annual", label: "Annual leave" },
  { id: "sick", label: "Sick leave" },
  { id: "maternity", label: "Maternity leave" },
  { id: "paternity", label: "Paternity leave" },
  { id: "compassionate", label: "Compassionate leave" },
  { id: "study", label: "Study leave" },
  { id: "unpaid", label: "Unpaid leave" },
];
export const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  [
    "approved",
    "present",
    "hired",
    "finalised",
    "acknowledged",
    "resolved",
    "completed",
    "returned",
    "good",
  ].includes(s)
    ? "ok"
    : [
          "pending",
          "late",
          "proposed",
          "received",
          "investigating",
          "interview",
          "shortlisted",
          "offer",
          "self_submitted",
          "reviewed",
          "expiring",
        ].includes(s)
      ? "warn"
      : ["rejected", "absent", "declined", "expired", "lost", "damaged", "escalated"].includes(s)
        ? "danger"
        : "neutral";

/** Find one staff member by name or e-mail and pick them. */
export function StaffPicker({
  label = "Find a staff member",
  picked,
  onPick,
  base,
}: {
  label?: string;
  picked?: string;
  onPick: (p: Person) => void;
  base: string;
}) {
  const [text, setText] = useState("");
  const typed = useDebounced(text, 300);
  const q = useGet<Person[]>(
    typed.trim().length >= 2 ? `${base}/people?q=${encodeURIComponent(typed.trim())}` : null,
    [typed],
  );
  return (
    <div className="space-y-2">
      <SearchBox label={label} value={text} onChange={setText} />
      {typed.trim().length < 2 ? (
        <Hint>Type at least two letters of a name or e-mail.</Hint>
      ) : (
        <Loaded q={q} empty={<Empty>Nobody matches.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nobody matches.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={picked === p.id}
                      onClick={() => onPick(p)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === p.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">{p.name}</span>
                      <span className="block text-xs text-ink/65">
                        {p.title ?? ROLE_WORDS(p.role)}
                        {p.department ? ` · ${p.department}` : ""} · {p.email}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export const money0 = (n: number) => n.toLocaleString();
