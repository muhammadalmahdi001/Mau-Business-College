// A40 UX016 — user-friendly onboarding. One call for the dashboard: should the first-login prompt show, which guide to open (by role) and the next unfinished onboarding step. Builds on first-login-guidance-service (A39) and keeps its dismissal.
import { guidance, dismiss } from "./first-login-guidance-service.js";
const GUIDE_BY_ROLE: Record<string, { href: string; label: string }> = {
  STUDENT: { href: "/student/guides", label: "Start here: your learning guide" },
  TRAINER: { href: "/trainer/dashboard", label: "Set up your first course" },
};
export async function prompt(user: { id: string; role: string }, now = new Date()) {
  const g = (await guidance(user, now)) as unknown as {
    show?: boolean;
    firstLogin?: boolean;
  } & Record<string, unknown>;
  const show = !!(g.show ?? g.firstLogin);
  return {
    show,
    guide: GUIDE_BY_ROLE[user.role] ?? { href: "/help", label: "Take a tour" },
    guidance: g,
  };
}
export const hide = (user: { id: string; role: string }, now = new Date()) => dismiss(user, now);
