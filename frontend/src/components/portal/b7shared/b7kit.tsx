// B7 — small helpers shared by the batch B7 screens (quality assurance, counselling, attachment, compliance).
import { useId, useState, type ReactNode } from "react";
import { Tone } from "../ui56";
import { ToneBadge } from "../ui57";

export type PickedFile = { fileName: string; contentBase64: string };
/** Reads a chosen file as base64 so it can be sent in a JSON body. Files over `maxMb` are refused. */
export function FilePick({
  label,
  hint,
  maxMb = 2,
  onPick,
  accept,
}: {
  label: string;
  hint?: string;
  maxMb?: number;
  onPick: (f: PickedFile | null) => void;
  accept?: string;
}) {
  const id = useId();
  const [err, setErr] = useState("");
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
        className="mt-1 block min-h-[44px] w-full text-sm"
        onChange={(e) => {
          const f = e.target.files?.[0];
          setErr("");
          if (!f) {
            setName("");
            onPick(null);
            return;
          }
          if (f.size > maxMb * 1024 * 1024) {
            setErr(`That file is larger than ${maxMb} MB. Choose a smaller one.`);
            e.target.value = "";
            onPick(null);
            return;
          }
          const r = new FileReader();
          r.onerror = () => setErr("The file could not be read. Try again.");
          r.onload = () => {
            const s = String(r.result ?? "");
            setName(f.name);
            onPick({ fileName: f.name, contentBase64: s.slice(s.indexOf(",") + 1) });
          };
          r.readAsDataURL(f);
        }}
      />
      {name && !err && <p className="text-xs text-ink/60">Ready: {name}</p>}
      {err && (
        <p role="alert" className="text-xs text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

/** Maps backend status words onto badge tones. */
export function statusTone(s: string): Tone {
  if (
    [
      "closed",
      "complete",
      "completed",
      "approved",
      "verified",
      "met",
      "active",
      "done",
      "held",
      "green",
      "sound",
      "published",
      "on_track",
      "outstanding",
      "good",
      "cleared",
      "explained",
      "actioned",
    ].includes(s)
  )
    return "ok";
  if (
    [
      "overdue",
      "late",
      "rejected",
      "gap",
      "red",
      "failed",
      "high",
      "missed",
      "expired",
      "inadequate",
      "disputed",
      "off_track",
      "escalated",
    ].includes(s)
  )
    return "danger";
  if (
    [
      "draft",
      "submitted",
      "partial",
      "amber",
      "medium",
      "due_soon",
      "expiring",
      "requires_improvement",
      "stale",
      "pending",
      "awaiting_approval",
      "query",
      "planned",
      "open",
      "unassessed",
    ].includes(s)
  )
    return "warn";
  return "neutral";
}
export const Status = ({ s, text }: { s: string; text?: string }) => (
  <ToneBadge text={text ?? s.replace(/_/g, " ")} tone={statusTone(s)} />
);

/** A short list of "what is still needed" reasons shown beside a disabled button. */
export const firstProblem = (checks: [boolean, string][]) => checks.find(([bad]) => bad)?.[1] ?? "";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}
export const isoDay = (v: string) => (v ? new Date(`${v}T12:00:00`).toISOString() : "");
export const plusDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
export const asList = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const n1 = (v: unknown) => (typeof v === "number" ? Math.round(v * 10) / 10 : 0);
