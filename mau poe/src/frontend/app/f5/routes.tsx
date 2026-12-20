import type { Route } from "../router";
import { HubPage } from "./HubPage";
import { ScreenPage } from "./ScreenPage";
import { FeaturePage } from "./FeaturePage";

/** Every role gets the hub at /work and each task screen at /work/<screen>. The server decides which screens hold tasks for that role. */
const shared: Route[] = [
  { pattern: "/work", render: () => <HubPage /> },
  { pattern: "/work/:screen", render: (p) => <ScreenPage id={p.screen} key={p.screen} /> },
  {
    pattern: "/work/:screen/:feature",
    render: (p) => (
      <FeaturePage screen={p.screen} feature={p.feature} key={`${p.screen}/${p.feature}`} />
    ),
  },
];

export const ROUTES: Record<string, Route[]> = {
  learner: shared,
  trainer: shared,
  assessor: shared,
  verifier: shared,
  coordinator: shared,
  admin: shared,
};

export const TITLES: Record<string, string> = {
  "/work": "f5.hub.title",
};
