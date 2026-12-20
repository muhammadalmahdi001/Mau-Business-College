import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    preset?: "last_7_days" | "last_30_days" | "this_month" | "last_month" | "this_year";
    from?: string;
    to?: string;
    asOf: string;
    maxSpanDays?: number;
  },
  { from: string; to: string; days: number }
>(
  { code: "POE-REP-026", name: "Support configurable date ranges", roles: "any" },
  ({ preset, from, to, asOf, maxSpanDays = 731 }) => {
    const end = new Date(asOf.slice(0, 10) + "T00:00:00Z");
    const d = (x: Date) => x.toISOString().slice(0, 10);
    let f: string;
    let t: string;
    if (preset === "last_7_days") {
      t = d(end);
      f = d(new Date(end.getTime() - 6 * 86400000));
    } else if (preset === "last_30_days") {
      t = d(end);
      f = d(new Date(end.getTime() - 29 * 86400000));
    } else if (preset === "this_month") {
      f = d(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1)));
      t = d(end);
    } else if (preset === "last_month") {
      f = d(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1)));
      t = d(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0)));
    } else if (preset === "this_year") {
      f = d(new Date(Date.UTC(end.getUTCFullYear(), 0, 1)));
      t = d(end);
    } else {
      ensure(!!from && !!to, "give a preset or both dates");
      f = from!;
      t = to!;
      ensure(!isNaN(Date.parse(f)) && !isNaN(Date.parse(t)), "invalid dates");
    }
    ensure(f <= t, "start must not be after end");
    const days = Math.floor((Date.parse(t) - Date.parse(f)) / 86400000) + 1;
    ensure(days <= maxSpanDays, `range too long (max ${maxSpanDays} days)`);
    return { from: f, to: t, days };
  },
);
