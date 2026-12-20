import type { NavEntry, Persona } from "./personas";

const settings: NavEntry = {
  id: "settings",
  route: "/settings",
  icon: "sliders",
  labelKey: "nav8.settings",
  since: "F8",
};
const quality: NavEntry = {
  id: "quality",
  route: "/quality",
  icon: "clipboard-check",
  labelKey: "nav8.quality",
  since: "F8",
};
const accommodations: NavEntry = {
  id: "accommodations",
  route: "/accommodations",
  icon: "user",
  labelKey: "nav8.accommodations",
  since: "F8",
};
const requests: NavEntry = {
  id: "acc-requests",
  route: "/accommodation-requests",
  icon: "list",
  labelKey: "nav8.acc_requests",
  since: "F8",
};
const requirements: NavEntry = {
  id: "requirements",
  route: "/requirements",
  icon: "clipboard-check",
  labelKey: "nav8.requirements",
  since: "F8",
};
const platform: NavEntry = {
  id: "platform",
  route: "/platform",
  icon: "shield",
  labelKey: "nav8.platform",
  since: "F8",
};

/** Batch F8: Settings for the people who own the rules, quality checks for assessors, accommodations for learners, Platform for administrators. */
export const NAV_F8: Partial<Record<Persona, NavEntry[]>> = {
  learner: [requirements, accommodations],
  assessor: [quality],
  verifier: [settings, quality],
  coordinator: [settings, requests, quality],
  admin: [settings, requests, platform],
};
