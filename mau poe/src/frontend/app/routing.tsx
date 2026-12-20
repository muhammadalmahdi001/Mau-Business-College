import type { Route } from "./router";
import { matchRoute } from "./router";
import { HomePage } from "./pages/home";
import { PortfolioPage, EvidencePage } from "./pages/portfolio";
import { AddEvidencePage } from "./pages/add";
import { ProgressPage } from "./pages/progress";
import { FeedbackPage } from "./pages/feedback";
import { SubmitPage } from "./pages/submit";
import { NoticesPage } from "./pages/notices";
import { ProfilePage } from "./pages/profile";
import { OtherHomePage } from "./pages/other";
import { ReviewQueuePage } from "./pages/queue";
import { ReviewPage } from "./pages/review";
import { CoordinatorOverviewPage, LearnersPage, AssessorsPage } from "./pages/coordinator";
import { VerifyOverviewPage, VerifyPortfolioPage } from "./pages/verifier";
import { ActionsPage } from "./pages/actions";
import { TrainerHomePage, TrainerLearnersPage } from "./pages/trainer";
import { AdminHomePage, UsersPage, AuditPage, HealthPage } from "./pages/admin";
import * as F4A from "./f4a/routes";
import * as F4B from "./f4b/routes";
import * as F4C from "./f4c/routes";
import * as F4D from "./f4d/routes";
import * as F5 from "./f5/routes";
import * as F6 from "./f6/routes";
import * as F7 from "./f7/routes";
import * as F8 from "./f8/routes";

/**
 * The single source of truth for "which screens exist for which role".
 *
 * - `routesFor(persona)` is what the signed-in workspace can open.
 * - `ownersOf(path)` is who a path belongs to, so a screen that exists for another role can be answered with a clear
 *   "not part of your workspace" instead of a dead end.
 * - `fallbackFor(persona, path)` turns old, mistyped or too-deep links into the closest real screen.
 * The server still checks every call; this only decides what the screen shows.
 */
export const PERSONAS = [
  "learner",
  "trainer",
  "assessor",
  "verifier",
  "coordinator",
  "admin",
] as const;
export type PersonaId = (typeof PERSONAS)[number];

const MODULES = [F4A, F4B, F4C, F4D, F5, F6, F7, F8];

const LEARNER: Route[] = [
  { pattern: "/", render: () => <HomePage /> },
  { pattern: "/portfolio", render: () => <PortfolioPage /> },
  { pattern: "/portfolio/submit", render: () => <SubmitPage /> },
  { pattern: "/evidence/new", render: () => <AddEvidencePage /> },
  { pattern: "/evidence/:id", render: (p) => <EvidencePage id={p.id} /> },
  { pattern: "/progress", render: () => <ProgressPage /> },
  { pattern: "/feedback", render: () => <FeedbackPage /> },
  { pattern: "/notifications", render: () => <NoticesPage /> },
  { pattern: "/profile", render: () => <ProfilePage /> },
];
const acts: Route = { pattern: "/actions", render: () => <ActionsPage /> };
const common: Route[] = [
  { pattern: "/notifications", render: () => <NoticesPage /> },
  { pattern: "/profile", render: () => <ProfilePage /> },
];
const BY_PERSONA: Record<string, Route[]> = {
  verifier: [
    { pattern: "/", render: () => <VerifyOverviewPage /> },
    { pattern: "/verify/:id", render: (p) => <VerifyPortfolioPage id={p.id} /> },
    acts,
    ...common,
  ],
  trainer: [
    { pattern: "/", render: () => <TrainerHomePage /> },
    { pattern: "/learners", render: () => <TrainerLearnersPage /> },
    acts,
    ...common,
  ],
  assessor: [
    acts,
    { pattern: "/", render: () => <ReviewQueuePage /> },
    { pattern: "/review/:id", render: (p) => <ReviewPage id={p.id} /> },
    ...common,
  ],
  coordinator: [
    { pattern: "/", render: () => <CoordinatorOverviewPage /> },
    { pattern: "/learners", render: () => <LearnersPage /> },
    { pattern: "/review", render: () => <ReviewQueuePage /> },
    { pattern: "/review/:id", render: (p) => <ReviewPage id={p.id} /> },
    { pattern: "/assessors", render: () => <AssessorsPage /> },
    ...common,
  ],
  admin: [
    { pattern: "/", render: () => <AdminHomePage /> },
    { pattern: "/users", render: () => <UsersPage /> },
    { pattern: "/audit", render: () => <AuditPage /> },
    { pattern: "/health", render: () => <HealthPage /> },
    ...common,
  ],
};
const OTHER: Route[] = [
  { pattern: "/", render: () => <OtherHomePage /> },
  { pattern: "/profile", render: () => <ProfilePage /> },
];

/** Newer screens are tried first, so a dashboard can replace the older home screen for a role. */
const cache = new Map<string, Route[]>();
export function routesFor(persona: string): Route[] {
  let r = cache.get(persona);
  if (!r) {
    r = [
      ...MODULES.flatMap((m) => m.ROUTES[persona] ?? []),
      ...(persona === "learner" ? LEARNER : (BY_PERSONA[persona] ?? OTHER)),
    ];
    cache.set(persona, r);
  }
  return r;
}

export const TITLES: Record<string, string> = Object.assign(
  {
    "/actions": "nav.actions",
    "/learners": "nav.learners",
    "/review": "nav.review_queue",
    "/assessors": "nav.assessors",
    "/users": "nav.users",
    "/audit": "nav.audit",
    "/health": "nav.health",
    "/": "nav.home",
    "/portfolio": "nav.portfolio",
    "/evidence/new": "nav.add_evidence",
    "/progress": "nav.progress",
    "/feedback": "nav.feedback",
    "/profile": "nav.profile",
    "/notifications": "notices.title",
    "/portfolio/submit": "submit.title",
  } as Record<string, string>,
  ...MODULES.map((m) => m.TITLES),
);

/** The same path with older spellings turned into today's ("/console/x" is "/tools/x"). */
const canonical = (path: string): string => path.replace(/^\/console(?=\/|$)/, "/tools");
/** Every role that has a screen at this path. A dashboard link that names a role ("/dash/verifier") belongs to that role. */
export function ownersOf(path: string): string[] {
  const named = path.match(
    /^\/dash\/(learner|assessor|verifier|trainer|coordinator|admin)(\/.*)?$/,
  );
  if (named) return [named[1]];
  const c = canonical(path);
  return PERSONAS.filter((p) => matchRoute(routesFor(p), c));
}

/* ------------------------------------------------ old, mistyped and too-deep links ------------------------------------------------ */
type Alias = {
  from: RegExp;
  to: (m: RegExpMatchArray, persona: string) => string;
  only?: string[];
};
const homeOf = (persona: string) => (matchRoute(routesFor(persona), "/dash") ? "/dash" : "/");
const ALIASES: Alias[] = [
  { from: /^\/submit$/, to: () => "/portfolio/submit", only: ["learner"] },
  { from: /^\/(add|add-evidence|evidence\/add)$/, to: () => "/evidence/new", only: ["learner"] },
  { from: /^\/evidence$/, to: () => "/portfolio", only: ["learner"] },
  { from: /^\/learners\/([^/]+)$/, to: (m) => `/learners?open=${m[1]}`, only: ["trainer"] },
  {
    from: /^\/(queue|reviews)$/,
    to: (_m, p) => (p === "coordinator" ? "/review" : "/"),
    only: ["assessor", "coordinator"],
  },
  { from: /^\/review$/, to: () => "/", only: ["assessor"] },
  { from: /^\/(verify|sampling|verification)$/, to: () => "/", only: ["verifier"] },
  { from: /^\/(home|overview|dashboard)$/, to: (_m, p) => homeOf(p) },
  { from: /^\/(tasks|more-tasks)$/, to: () => "/work" },
  { from: /^\/console(\/.*)?$/, to: (m) => `/tools${m[1] ?? ""}` },
  { from: /^\/advanced$/, to: () => "/tools" },
  { from: /^\/(notices|alerts)$/, to: () => "/notifications" },
  { from: /^\/(help|account|me|settings\/profile)$/, to: () => "/profile" },
  // A dashboard link that names its role ("/dash/verifier/consistency") is the same dashboard without the role.
  {
    from: /^\/dash\/(learner|assessor|verifier|trainer|coordinator|admin)(\/.*)?$/,
    to: (m) => `/dash${m[2] ?? ""}`,
  },
];

/** Where an unmatched path should go instead, or null when nothing is close. Never a path that does not exist for this role. */
export function fallbackFor(persona: string, path: string): string | null {
  const own = routesFor(persona);
  for (const a of ALIASES) {
    if (a.only && !a.only.includes(persona)) continue;
    const m = path.match(a.from);
    if (!m) continue;
    const to = a.to(m, persona);
    const bare = to.split(/[?#]/)[0];
    if (matchRoute(own, bare)) return to;
  }
  const seg = path.split("/").filter(Boolean);
  for (let k = seg.length - 1; k >= 1; k--) {
    const prefix = `/${seg.slice(0, k).join("/")}`;
    if (matchRoute(own, prefix)) return prefix;
  }
  return null;
}
