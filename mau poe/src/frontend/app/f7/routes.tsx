import type { Route } from "../router";
import { ConsolePage } from "./ConsolePage";

const staff: Route[] = [
  { pattern: "/tools", render: () => <ConsolePage /> },
  { pattern: "/tools/:code", render: (p) => <ConsolePage code={p.code} key={p.code} /> },
];
export const ROUTES: Record<string, Route[]> = {
  trainer: staff,
  assessor: staff,
  verifier: staff,
  coordinator: staff,
  admin: staff,
};
export const TITLES: Record<string, string> = { "/tools": "cn.title" };
