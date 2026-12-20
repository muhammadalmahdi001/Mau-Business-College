import { defineService, ensure } from "../../core/service";
export default defineService<
  { instantUtc: string; timeZone?: string; style?: "date" | "datetime" },
  { utcIso: string; display: string; timeZone: string }
>(
  {
    code: "POE-AUD-020",
    name: "Ensure timestamps are stored consistently and displayed in the configured timezone",
    roles: "any",
  },
  ({ instantUtc, timeZone = "Africa/Nairobi", style = "datetime" }) => {
    const d = new Date(instantUtc);
    ensure(!isNaN(d.getTime()), "invalid timestamp");
    const opt: Intl.DateTimeFormatOptions =
      style === "date"
        ? { dateStyle: "medium", timeZone }
        : { dateStyle: "medium", timeStyle: "short", timeZone };
    return {
      utcIso: d.toISOString(),
      display: new Intl.DateTimeFormat("en-KE", opt).format(d),
      timeZone,
    };
  },
);
