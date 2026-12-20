import type { Route } from "../router";
import { AppealDetailPage, AppealsPage } from "./AppealsPage";
import { AppealQueuePage } from "./AppealQueuePage";
import { RplPage } from "./RplPage";
import { SupervisionLearnerPage, SupervisionPage } from "./SupervisionPage";
import { WorkplacePage } from "./WorkplacePage";

export const ROUTES: Record<string, Route[]> = {
  learner: [
    { pattern: "/workplace", render: () => <WorkplacePage /> },
    { pattern: "/rpl", render: () => <RplPage /> },
    { pattern: "/appeals", render: () => <AppealsPage /> },
    { pattern: "/appeals/:id", render: (p) => <AppealDetailPage id={p.id} /> },
  ],
  trainer: [
    { pattern: "/supervision", render: () => <SupervisionPage /> },
    { pattern: "/supervision/:id", render: (p) => <SupervisionLearnerPage id={p.id} /> },
  ],
  coordinator: [{ pattern: "/appeals", render: () => <AppealQueuePage /> }],
};

export const TITLES: Record<string, string> = {
  "/workplace": "wp.title",
  "/rpl": "rpl.title",
  "/appeals": "ap.title",
  "/supervision": "sup.title",
};
