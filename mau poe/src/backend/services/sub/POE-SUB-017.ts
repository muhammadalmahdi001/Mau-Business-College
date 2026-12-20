import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{ portfolioId: string; dueAt: string; state: string; extensionUntil?: string }>;
    asOf?: string;
    dueSoonDays?: number;
  },
  Array<{
    portfolioId: string;
    status: "overdue" | "due_soon" | "on_track";
    effectiveDue: string;
    daysDelta: number;
  }>
>(
  {
    code: "POE-SUB-017",
    name: "Support deadline and overdue tracking",
    roles: "any",
    covers: ["POE-REP-011"],
  },
  ({ items, asOf, dueSoonDays = 7 }, ctx) => {
    const now = new Date(asOf ?? ctx.now().toISOString()).getTime();
    return items
      .filter(
        (i) =>
          !["submitted", "under_review", "verified", "archived", "withdrawn"].includes(i.state),
      )
      .map((i) => {
        const due = i.extensionUntil && i.extensionUntil > i.dueAt ? i.extensionUntil : i.dueAt;
        const d = Math.ceil((new Date(due).getTime() - now) / 86400000);
        return {
          portfolioId: i.portfolioId,
          status:
            d < 0
              ? ("overdue" as const)
              : d <= dueSoonDays
                ? ("due_soon" as const)
                : ("on_track" as const),
          effectiveDue: due,
          daysDelta: d,
        };
      })
      .sort((a, b) => a.daysDelta - b.daysDelta);
  },
);
