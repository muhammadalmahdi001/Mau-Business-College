import { Avatar, relativeDay, formatDate, useDesign, type StatusType } from "./design";
import { useT } from "./i18n/i18n";
import type { Key } from "./i18n/en";

/** A row of count pills used as filters (All · 148, Assessors · 12). One is on; the rest are buttons. */
export function Pills<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="poe-pills" role="radiogroup" aria-label={label}>
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          role="radio"
          aria-checked={value === i.id}
          className={value === i.id ? "is-on" : ""}
          onClick={() => onChange(i.id)}
        >
          {i.label}
          {i.count !== undefined ? <span className="poe-pills__n"> · {i.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Avatar beside a name and an optional second line. Decorative avatar: the name is the label. */
export function PersonCell({
  name,
  sub,
  size = 32,
}: {
  name: string;
  sub?: string | null;
  size?: 24 | 32 | 40;
}) {
  return (
    <span className="poe-person">
      <Avatar name={name} size={size} />
      <span className="poe-person__t">
        <span className="poe-person__name">{name}</span>
        {sub ? <span className="poe-person__sub">{sub}</span> : null}
      </span>
    </span>
  );
}

/** Today / Tomorrow / Fri 13 Nov, or "Overdue" when it has passed. */
export function useDueLabel() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  return (iso: string | null, overdueDays = 0): string => {
    if (!iso) return "—";
    if (overdueDays > 0) return t("queue.due.overdue");
    const d = new Date(iso);
    const words = {
      today: t("common.today" as Key),
      yesterday: t("common.yesterday" as Key),
      tomorrow: t("common.tomorrow" as Key),
    };
    const diff = Math.round((d.getTime() - Date.now()) / 86_400_000);
    if (diff >= -1 && diff <= 1) return relativeDay(d, new Date(), words, locale, timeZone);
    return new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone,
    }).format(d);
  };
}
export function useFmtDate() {
  const { locale, timeZone } = useDesign();
  return (iso: string | null | undefined) => (iso ? formatDate(iso, locale, timeZone) : "—");
}
/** "5 minutes ago" style, in the person's language. */
export function useAgo() {
  const { locale } = useDesign();
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return (iso: string) => {
    const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
    const a = Math.abs(s);
    if (a < 60) return rtf.format(Math.round(s / 1), "second");
    if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
    if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
    return rtf.format(Math.round(s / 86400), "day");
  };
}

export const QUEUE_CHIP: Record<string, StatusType> = {
  waiting: "waiting",
  overdue: "returned",
  resubmitted: "info",
  decided: "accepted",
};
export const downloadText = (name: string, text: string, type = "text/csv;charset=utf-8") => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
