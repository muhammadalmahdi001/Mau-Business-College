import type { NavEntry, Persona } from "./personas";

/** Batch F6 gives two existing back-end features a screen: the verification report and feature-usage coverage. */
export const NAV_F6: Partial<Record<Persona, NavEntry[]>> = {
  verifier: [
    {
      id: "report",
      route: "/report",
      icon: "document-check",
      labelKey: "nav6.report",
      since: "F6",
      after: "actions",
    },
  ],
  admin: [
    {
      id: "coverage",
      route: "/coverage",
      icon: "list",
      labelKey: "nav6.coverage",
      since: "F6",
      after: "health",
    },
  ],
};
