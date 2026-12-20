import type { NavEntry, Persona } from "./personas";

/** Batch F7: Tools lists every back-end feature a staff role may run, so none is out of reach. */
const entry: NavEntry = {
  id: "console",
  route: "/tools",
  icon: "tools",
  labelKey: "nav7.console",
  since: "F7",
};
export const NAV_F7: Partial<Record<Persona, NavEntry[]>> = {
  trainer: [entry],
  assessor: [entry],
  verifier: [entry],
  coordinator: [entry],
  admin: [entry],
};
