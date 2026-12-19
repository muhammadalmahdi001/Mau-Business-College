// A40 UX019 — every screen shows dates and times the same way: the person's own time zone (else the college's) and the college's date pattern, from /registry-ux40/date-time. Falls back to the browser's settings until the configuration has loaded.
import { useEffect, useState } from "react";
import { cachedFetch } from "./apiCache";
export type DateTimeConfig = { timeZone: string; locale?: string; hour12?: boolean };
let cfg: DateTimeConfig | null = null;
export const setDateTimeConfig = (c: DateTimeConfig) => {
  cfg = c;
};
export function formatDateTime(v: string | Date | null | undefined, withTime = true): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  if (isNaN(d.getTime())) return "";
  const o: Intl.DateTimeFormatOptions = {
    timeZone: cfg?.timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: cfg?.hour12 } : {}),
  };
  try {
    return new Intl.DateTimeFormat(cfg?.locale ?? "en-GB", o).format(d);
  } catch {
    return d
      .toISOString()
      .slice(0, withTime ? 16 : 10)
      .replace("T", " ");
  }
}
export function useDateTimeConfig() {
  const [ready, set] = useState(!!cfg);
  useEffect(() => {
    if (cfg) return;
    cachedFetch<DateTimeConfig>("/registry-ux40/date-time")
      .then((c) => {
        cfg = c;
        set(true);
      })
      .catch(() => undefined);
  }, []);
  return ready;
}
