import type { Route } from "../router";
import { AccommodationRequestsPage, AccommodationsPage } from "./AccommodationPages";
import { RequirementsPage } from "./RequirementsPage";
import { PlatformPage } from "./PlatformPage";
import { QualityCheckPage, QualityQueuePage } from "./QualityPages";
import { SettingPage } from "./SettingPage";
import { SettingsPage } from "./SettingsPage";
import { VersionPage } from "./VersionPage";

/** Batch F8 screens. The server checks every call, so a person who opens a screen their role cannot use sees a plain refusal, not data. */
const settings: Route[] = [
  { pattern: "/settings", render: () => <SettingsPage /> },
  {
    pattern: "/settings/version/:id",
    render: (p) => <VersionPage id={decodeURIComponent(p.id)} />,
  },
  { pattern: "/settings/:id", render: (p) => <SettingPage id={decodeURIComponent(p.id)} /> },
];
const quality: Route[] = [
  { pattern: "/quality", render: () => <QualityQueuePage /> },
  { pattern: "/quality/:id", render: (p) => <QualityCheckPage id={decodeURIComponent(p.id)} /> },
];
const requests: Route[] = [
  { pattern: "/accommodation-requests", render: () => <AccommodationRequestsPage /> },
];

export const ROUTES: Record<string, Route[]> = {
  learner: [
    { pattern: "/requirements", render: () => <RequirementsPage /> },
    { pattern: "/accommodations", render: () => <AccommodationsPage /> },
  ],
  assessor: quality,
  verifier: [...settings, ...quality],
  coordinator: [...settings, ...requests, ...quality],
  admin: [...settings, ...requests, { pattern: "/platform", render: () => <PlatformPage /> }],
};
export const TITLES: Record<string, string> = {
  "/settings": "nav8.settings",
  "/quality": "nav8.quality",
  "/accommodations": "nav8.accommodations",
  "/accommodation-requests": "nav8.acc_requests",
  "/platform": "nav8.platform",
  "/requirements": "nav8.requirements",
};
