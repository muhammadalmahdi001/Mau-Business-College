import type { Route } from "../router";
import {
  AssessorDashboardPage,
  AssessorDecisionsPage,
  AssessorLearnersPage,
} from "./AssessorPages";
import { TrainerCohortPage, TrainerDashboardPage } from "./TrainerPages";
import { ConsistencyPage, VerifierDashboardPage } from "./VerifierPages";

export const ROUTES: Record<string, Route[]> = {
  assessor: [
    { pattern: "/dash", render: () => <AssessorDashboardPage /> },
    { pattern: "/dash/decisions", render: () => <AssessorDecisionsPage /> },
    { pattern: "/dash/learners", render: () => <AssessorLearnersPage /> },
  ],
  verifier: [
    { pattern: "/dash", render: () => <VerifierDashboardPage /> },
    { pattern: "/dash/consistency", render: () => <ConsistencyPage /> },
  ],
  trainer: [
    { pattern: "/dash", render: () => <TrainerDashboardPage /> },
    { pattern: "/dash/cohort", render: () => <TrainerCohortPage /> },
  ],
};

export const TITLES: Record<string, string> = {
  "/dash": "nav4c.dash",
  "/dash/decisions": "asd.title",
  "/dash/learners": "asl.title",
  "/dash/consistency": "cs.title",
  "/dash/cohort": "tc.title",
};
