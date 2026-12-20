import { achievements } from "./f4a/achievements";
import { calendar } from "./f4a/calendar";
import { dashboard } from "./f4a/dashboard";
import { getGoals, setGoal } from "./f4a/goals";
import { resultRows, results } from "./f4a/results";
import { skills } from "./f4a/skills";
import { timeline } from "./f4a/timeline";
import { dispatch, type RouteModule } from "./dash-kit";
import type { NavEntry, Persona } from "./personas";

/** Stream A: learner dashboards. All routes are for learners only; the loaders check the role. */
export const NAV_F4: Partial<Record<Persona, NavEntry[]>> = {
  learner: [
    {
      id: "calendar",
      route: "/calendar",
      icon: "calendar",
      labelKey: "nav4a.calendar",
      since: "F4",
      after: "progress",
    },
    {
      id: "skills",
      route: "/skills",
      icon: "chart-bars",
      labelKey: "nav4a.skills",
      since: "F4",
      after: "calendar",
    },
    {
      id: "results",
      route: "/results",
      icon: "document-check",
      labelKey: "nav4a.results",
      since: "F4",
      after: "feedback",
    },
    {
      id: "achievements",
      route: "/achievements",
      icon: "star",
      labelKey: "nav4a.achievements",
      since: "F4",
      after: "results",
    },
    {
      id: "timeline",
      route: "/timeline",
      icon: "clock",
      labelKey: "nav4a.timeline",
      since: "F4",
      after: "achievements",
    },
  ],
};

export const routes: RouteModule = (input) =>
  dispatch(input, [
    ["GET", "/learner/dashboard", ({ input: i }) => dashboard(i.c)],
    ["GET", "/learner/calendar", ({ input: i }) => calendar(i.c, i.query)],
    ["GET", "/learner/results", ({ input: i }) => results(i.c)],
    ["GET", "/learner/results/rows", ({ input: i }) => ({ rows: resultRows(i.c) })],
    ["GET", "/learner/achievements", ({ input: i }) => achievements(i.c)],
    ["GET", "/learner/timeline", ({ input: i }) => timeline(i.c, i.query)],
    ["GET", "/learner/skills", ({ input: i }) => skills(i.c)],
    ["GET", "/learner/goals", ({ input: i }) => getGoals(i.c)],
    ["POST", "/learner/goals", async ({ input: i }) => setGoal(i.c, await i.body())],
  ]);
