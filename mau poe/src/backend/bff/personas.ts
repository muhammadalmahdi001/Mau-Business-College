import type { Actor, Role } from "../core/types";

/** The people the interface is built for. A person can hold several roles; the interface shows one workspace at a time. */
export type Persona = "learner" | "trainer" | "assessor" | "verifier" | "coordinator" | "admin";

const PRIORITY: Array<{ persona: Persona; roles: Role[] }> = [
  { persona: "learner", roles: ["student"] },
  { persona: "assessor", roles: ["internal_assessor", "rpl_assessor", "external_assessor"] },
  { persona: "verifier", roles: ["internal_verifier", "external_verifier"] },
  { persona: "trainer", roles: ["trainer", "attachment_supervisor", "employer_rep"] },
  { persona: "coordinator", roles: ["programme_coordinator", "centre_manager"] },
  {
    persona: "admin",
    roles: ["system_admin", "institution_admin", "registrar", "qa_officer", "auditor"],
  },
];

export function personasFor(actor: Actor): Persona[] {
  return PRIORITY.filter((p) => p.roles.some((r) => actor.roles.includes(r))).map((p) => p.persona);
}
export function activePersona(actor: Actor, requested?: string | null): Persona | null {
  const all = personasFor(actor);
  if (requested && (all as string[]).includes(requested)) return requested as Persona;
  return all[0] ?? null;
}

/** Plain role words shown under the person's name. The client translates `roleKey`. */
export const ROLE_KEY: Record<Persona, string> = {
  learner: "role.learner",
  trainer: "role.trainer",
  assessor: "role.assessor",
  verifier: "role.verifier",
  coordinator: "role.coordinator",
  admin: "role.admin",
};

export interface NavEntry {
  id: string;
  route: string;
  icon: string;
  labelKey: string;
  /** Which batch ships the screen. Items later than CURRENT_BATCH are not offered, so nobody meets a dead link. */ since: string;
  countKey?: "feedback" | "review_queue" | "quality" | "appeals" | "actions";
  tab?: boolean;
  /** Menu group: 'work' | 'insight' | 'manage'. Set by navigationFor, never by hand. */ section?:
    | "work"
    | "insight"
    | "manage";
  /** Id of the entry this one follows (F4 entries only). */ after?: string;
}
export const CURRENT_BATCH = "F8";

/** Navigation is data: it is chosen on the server from the person's role, never filtered by the client. */
export const NAV: Record<Persona, NavEntry[]> = {
  learner: [
    { id: "home", route: "/", icon: "home", labelKey: "nav.home", since: "F1", tab: true },
    {
      id: "portfolio",
      route: "/portfolio",
      icon: "folder",
      labelKey: "nav.portfolio",
      since: "F1",
      tab: true,
    },
    {
      id: "add",
      route: "/evidence/new",
      icon: "camera",
      labelKey: "nav.add_evidence",
      since: "F1",
      tab: true,
    },
    {
      id: "progress",
      route: "/progress",
      icon: "chart-bars",
      labelKey: "nav.progress",
      since: "F1",
    },
    {
      id: "feedback",
      route: "/feedback",
      icon: "flag",
      labelKey: "nav.feedback",
      since: "F1",
      countKey: "feedback",
      tab: true,
    },
    {
      id: "workplace",
      route: "/workplace",
      icon: "briefcase",
      labelKey: "nav.workplace",
      since: "F4",
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
  trainer: [
    { id: "overview", route: "/", icon: "home", labelKey: "nav.overview", since: "F3", tab: true },
    {
      id: "learners",
      route: "/learners",
      icon: "users",
      labelKey: "nav.my_learners",
      since: "F3",
      tab: true,
    },
    {
      id: "actions",
      route: "/actions",
      icon: "clipboard-check",
      labelKey: "nav.actions",
      since: "F3",
      tab: true,
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
  assessor: [
    {
      id: "queue",
      route: "/",
      icon: "clipboard-check",
      labelKey: "nav.review_queue",
      since: "F2",
      countKey: "review_queue",
      tab: true,
    },
    {
      id: "actions",
      route: "/actions",
      icon: "flag",
      labelKey: "nav.actions",
      since: "F3",
      tab: true,
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
  verifier: [
    {
      id: "overview",
      route: "/",
      icon: "clipboard-check",
      labelKey: "nav.verification",
      since: "F3",
      tab: true,
    },
    {
      id: "actions",
      route: "/actions",
      icon: "flag",
      labelKey: "nav.actions",
      since: "F3",
      tab: true,
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
  coordinator: [
    { id: "overview", route: "/", icon: "home", labelKey: "nav.overview", since: "F2", tab: true },
    {
      id: "learners",
      route: "/learners",
      icon: "users",
      labelKey: "nav.learners",
      since: "F2",
      tab: true,
    },
    {
      id: "queue",
      route: "/review",
      icon: "clipboard-check",
      labelKey: "nav.review_queue",
      since: "F2",
      countKey: "review_queue",
      tab: true,
    },
    {
      id: "assessors",
      route: "/assessors",
      icon: "list",
      labelKey: "nav.assessors",
      since: "F2",
      tab: true,
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
  admin: [
    { id: "overview", route: "/", icon: "home", labelKey: "nav.overview", since: "F2", tab: true },
    { id: "users", route: "/users", icon: "users", labelKey: "nav.users", since: "F2", tab: true },
    { id: "audit", route: "/audit", icon: "shield", labelKey: "nav.audit", since: "F2", tab: true },
    {
      id: "health",
      route: "/health",
      icon: "chart-bars",
      labelKey: "nav.health",
      since: "F2",
      tab: true,
    },
    {
      id: "profile",
      route: "/profile",
      icon: "user",
      labelKey: "nav.profile",
      since: "F1",
      tab: true,
    },
  ],
};

const ORDER = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"];
export const built = (since: string) => ORDER.indexOf(since) <= ORDER.indexOf(CURRENT_BATCH);

/** Batch F4 adds screens per role. Each stream lists its own entries; `order` places them (lower first) among the existing ones. */
import { NAV_F4 as NAV_A } from "./f4a-learner";
import { NAV_F4 as NAV_B } from "./f4b-workplace";
import { NAV_F4 as NAV_C } from "./f4c-staff";
import { NAV_F4 as NAV_D } from "./f4d-oversight";
import { NAV_F5 as NAV_E } from "./f5/screens";
import { NAV_F6 as NAV_G } from "./f6-nav";
import { NAV_F7 as NAV_H } from "./f7-nav";
import { NAV_F8 as NAV_I } from "./f8-nav";
const EXTRA = [NAV_A, NAV_B, NAV_C, NAV_D, NAV_E, NAV_G, NAV_H, NAV_I];

/** Entries are merged by id: an F4 entry with the id of an older one replaces it (so a dashboard can take over a route or label). */
export function navFor(persona: Persona): NavEntry[] {
  const out = [...NAV[persona]];
  for (const extra of EXTRA) {
    for (const e of extra[persona] ?? []) {
      const i = out.findIndex((x) => x.id === e.id);
      if (i >= 0) out[i] = e;
      else {
        const at = e.after ? out.findIndex((x) => x.id === e.after) : -1;
        if (at >= 0) out.splice(at + 1, 0, e);
        else out.splice(Math.max(0, out.length - 1), 0, e); // before Profile, which stays last
      }
    }
  }
  return out;
}
/** Long menus are split into three groups so people can find things: the work itself, results and reports, and setup. Profile stays last, outside the groups. */
export const SECTION_OF: Record<string, "work" | "insight" | "manage"> = {
  overview: "work",
  home: "work",
  queue: "work",
  workbench: "work",
  learners: "work",
  my_learners: "work",
  plan: "work",
  cohort: "work",
  assign: "work",
  assessors: "work",
  portfolio: "work",
  add: "work",
  skills: "work",
  workplace: "work",
  rpl: "work",
  verification: "work",
  supervision: "work",
  tasks: "work",
  calendar: "work",
  users: "work",
  progress: "insight",
  feedback: "insight",
  results: "insight",
  achievements: "insight",
  timeline: "insight",
  appeals: "insight",
  decisions: "insight",
  consistency: "insight",
  dash: "insight",
  report: "insight",
  reports: "insight",
  sla: "insight",
  capacity: "insight",
  quality: "insight",
  coverage: "insight",
  actions: "insight",
  audit: "manage",
  security: "manage",
  storage: "manage",
  health: "manage",
  records: "manage",
  settings: "manage",
  "acc-requests": "manage",
  platform: "manage",
  accommodations: "manage",
  requirements: "manage",
  console: "manage",
};
export function navigationFor(persona: Persona): NavEntry[] {
  return navFor(persona)
    .filter((n) => built(n.since))
    .map((n) => (SECTION_OF[n.id] && n.id !== "profile" ? { ...n, section: SECTION_OF[n.id] } : n));
}
