// A40 UX011 — a status that says it in words and an icon (the icon is decoration; the word is what a screen reader reads), with the plain meaning as a tooltip.
import { statusInfo, type Tone } from "../../lib/statusVocabulary";
const TONE: Record<Tone, string> = {
  good: "bg-green-50 text-green-900 border-green-300",
  warn: "bg-amber-50 text-amber-900 border-amber-300",
  bad: "bg-red-50 text-red-900 border-red-300",
  info: "bg-sky-50 text-sky-900 border-sky-300",
  neutral: "bg-slate-50 text-slate-800 border-slate-300",
};
export default function StatusBadge({ status }: { status: string }) {
  const s = statusInfo(status);
  return (
    <span
      title={s.meaning || undefined}
      className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs ${TONE[s.tone]}`}
    >
      <span aria-hidden="true">{s.icon}</span>
      <span>{s.label}</span>
    </span>
  );
}
