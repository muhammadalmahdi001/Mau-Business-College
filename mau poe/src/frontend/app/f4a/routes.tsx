import type { Route } from "../router";
import { AchievementsPage } from "./AchievementsPage";
import { CalendarPage } from "./CalendarPage";
import { LearnerDashboardPage } from "./DashboardPage";
import { GoalsPage } from "./GoalsPage";
import { ResultsPage } from "./ResultsPage";
import { SkillsPage } from "./SkillsPage";
import { TimelinePage } from "./TimelinePage";

/** Persona -> routes. These are placed in front of the existing routes, so '/' here replaces the older home screen. */
export const ROUTES: Record<string, Route[]> = {
  learner: [
    { pattern: "/", render: () => <LearnerDashboardPage /> },
    { pattern: "/calendar", render: () => <CalendarPage /> },
    { pattern: "/results", render: () => <ResultsPage /> },
    { pattern: "/achievements", render: () => <AchievementsPage /> },
    { pattern: "/timeline", render: () => <TimelinePage /> },
    { pattern: "/skills", render: () => <SkillsPage /> },
    { pattern: "/goals", render: () => <GoalsPage /> },
  ],
};

/** Path -> i18n key, used for the browser tab title. */
export const TITLES: Record<string, string> = {
  "/calendar": "nav4a.calendar",
  "/results": "nav4a.results",
  "/achievements": "nav4a.achievements",
  "/timeline": "nav4a.timeline",
  "/skills": "nav4a.skills",
  "/goals": "goal.title",
};
