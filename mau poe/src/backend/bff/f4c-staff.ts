import { assessorDashboard, assessorDecisions, assessorLearners } from "./f4c/assessor";
import { trainerCohort, trainerDashboard } from "./f4c/trainer";
import { verifierConsistency, verifierDashboard } from "./f4c/verifier";
import { dispatch, type RouteModule } from "./dash-kit";
import type { NavEntry, Persona } from "./personas";

/** Stream C: dashboards for assessors, verifiers and trainers. Role checks live in the loaders. */
export const NAV_F4: Partial<Record<Persona, NavEntry[]>> = {
  assessor: [
    { id: "dash", route: "/dash", icon: "chart-bars", labelKey: "nav4c.dash", since: "F4" },
    {
      id: "decisions",
      route: "/dash/decisions",
      icon: "document-check",
      labelKey: "nav4c.decisions",
      since: "F4",
      after: "queue",
    },
    {
      id: "my_learners",
      route: "/dash/learners",
      icon: "users",
      labelKey: "nav4c.my_learners",
      since: "F4",
      after: "decisions",
    },
  ],
  verifier: [
    { id: "dash", route: "/dash", icon: "chart-bars", labelKey: "nav4c.dash", since: "F4" },
    {
      id: "consistency",
      route: "/dash/consistency",
      icon: "layers",
      labelKey: "nav4c.consistency",
      since: "F4",
      after: "overview",
    },
  ],
  trainer: [
    { id: "dash", route: "/dash", icon: "chart-bars", labelKey: "nav4c.dash", since: "F4" },
    {
      id: "cohort",
      route: "/dash/cohort",
      icon: "users",
      labelKey: "nav4c.cohort",
      since: "F4",
      after: "learners",
    },
  ],
};

export const routes: RouteModule = (input) =>
  dispatch(input, [
    ["GET", "/dash/assessor", ({ input: i }) => assessorDashboard(i.c)],
    ["GET", "/dash/assessor/decisions", ({ input: i }) => assessorDecisions(i.c, i.query)],
    ["GET", "/dash/assessor/learners", ({ input: i }) => assessorLearners(i.c)],
    ["GET", "/dash/verifier", ({ input: i }) => verifierDashboard(i.c)],
    ["GET", "/dash/verifier/consistency", ({ input: i }) => verifierConsistency(i.c)],
    ["GET", "/dash/trainer", ({ input: i }) => trainerDashboard(i.c)],
    ["GET", "/dash/trainer/cohort", ({ input: i }) => trainerCohort(i.c)],
  ]);
