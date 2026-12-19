// A40 UX — pure rules for usability features: feedback triage, search parsing, status vocabulary, keyboard map, route help, tips, client cache policy, draft policy, notification politeness, terminology enforcement, usability-test metrics and source-coverage scans.

/** UX020 */
export const FEEDBACK_CATEGORIES = ["bug", "confusing", "idea", "praise", "accessibility", "other"];
export const FEEDBACK_STATUS = ["new", "triaged", "planned", "done", "declined"];
export const FEEDBACK_FLOW: Record<string, string[]> = {
  new: ["triaged", "declined"],
  triaged: ["planned", "done", "declined"],
  planned: ["done", "declined"],
  done: [],
  declined: ["triaged"],
};
export const feedbackProblem = (f: {
  route: string;
  category: string;
  message: string;
  rating?: number | null;
}): string | null =>
  !f.route.startsWith("/") || f.route.length > 200
    ? "Say which page this is about."
    : !FEEDBACK_CATEGORIES.includes(f.category)
      ? `Category: ${FEEDBACK_CATEGORIES.join(", ")}.`
      : f.message.trim().length < 5 || f.message.length > 2000
        ? "Write 5 to 2000 characters."
        : f.rating != null && (!Number.isInteger(f.rating) || f.rating < 1 || f.rating > 5)
          ? "Rating is 1 to 5."
          : null;
export const triageProblem = (from: string, to: string, note?: string) =>
  !FEEDBACK_STATUS.includes(to)
    ? "Unknown status."
    : !(FEEDBACK_FLOW[from] ?? []).includes(to)
      ? `Feedback cannot move from ${from} to ${to}.`
      : to === "declined" && (note ?? "").trim().length < 5
        ? "Say why it is declined."
        : null;
export function feedbackSummary(
  rows: { route: string; category: string; rating: number | null; status: string }[],
) {
  const byRoute = new Map<string, { n: number; sum: number; rated: number }>();
  for (const r of rows) {
    const x = byRoute.get(r.route) ?? { n: 0, sum: 0, rated: 0 };
    x.n++;
    if (r.rating) {
      x.sum += r.rating;
      x.rated++;
    }
    byRoute.set(r.route, x);
  }
  const routes = [...byRoute.entries()]
    .map(([route, x]) => ({
      route,
      count: x.n,
      avgRating: x.rated ? Math.round((x.sum / x.rated) * 10) / 10 : null,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const byCategory: Record<string, number> = {};
  for (const r of rows) byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
  return {
    total: rows.length,
    open: rows.filter((r) => r.status === "new").length,
    byCategory,
    routes,
  };
}
/** UX010 — "status:open course:BIT101 \"late work\" essay" → terms + filters. */
export function parseSearch(q: string, allowed: string[] = []) {
  const filters: Record<string, string> = {},
    terms: string[] = [];
  const re = /(\w+):("([^"]*)"|\S+)|"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.slice(0, 300)))) {
    if (m[1]) {
      const k = m[1].toLowerCase(),
        v = (m[3] ?? m[2]).replace(/^"|"$/g, "");
      if (allowed.includes(k)) filters[k] = v;
      else terms.push(`${m[1]}:${v}`);
    } else terms.push((m[4] ?? m[5]).trim());
  }
  return {
    terms: terms.filter(Boolean),
    filters,
    empty: terms.length === 0 && Object.keys(filters).length === 0,
  };
}
export const SEARCH_SURFACES: Record<string, string[]> = {
  "student-courses": ["status", "course"],
  "student-assignments": ["status", "course", "due"],
  "admin-students": ["status", "programme", "intake"],
  "trainer-gradebook": ["status", "course"],
  "help-centre": ["topic"],
  library: ["type", "subject"],
};
/** UX011 — every status needs a word and an icon, never colour alone. */
export const STATUS_VOCAB: Record<
  string,
  {
    label: string;
    icon: string;
    tone: "good" | "warn" | "bad" | "info" | "neutral";
    meaning: string;
  }
> = {
  submitted: {
    label: "Submitted",
    icon: "✔",
    tone: "good",
    meaning: "Handed in and waiting to be marked.",
  },
  graded: { label: "Graded", icon: "★", tone: "good", meaning: "Marked: the result is available." },
  pending: { label: "Pending", icon: "⏳", tone: "warn", meaning: "Waiting for someone to act." },
  overdue: { label: "Overdue", icon: "⚠", tone: "bad", meaning: "The due date has passed." },
  draft: { label: "Draft", icon: "✎", tone: "neutral", meaning: "Not yet sent." },
  open: { label: "Open", icon: "●", tone: "info", meaning: "In progress or accepting input." },
  closed: { label: "Closed", icon: "■", tone: "neutral", meaning: "No longer accepting changes." },
  approved: { label: "Approved", icon: "✔", tone: "good", meaning: "Accepted." },
  rejected: { label: "Rejected", icon: "✖", tone: "bad", meaning: "Not accepted." },
  decided: { label: "Decided", icon: "⚖", tone: "info", meaning: "A decision has been made." },
  under_review: { label: "Under review", icon: "🔍", tone: "warn", meaning: "Being looked at." },
  active: { label: "Active", icon: "●", tone: "good", meaning: "Currently running." },
  failed: { label: "Failed", icon: "✖", tone: "bad", meaning: "It did not work." },
  scheduled: { label: "Scheduled", icon: "📅", tone: "info", meaning: "Planned for a later time." },
  resolved: { label: "Resolved", icon: "✔", tone: "good", meaning: "The issue is closed." },
  escalated: {
    label: "Escalated",
    icon: "▲",
    tone: "bad",
    meaning: "Passed to a more senior person.",
  },
};
export const statusInfo = (s: string) =>
  STATUS_VOCAB[s.toLowerCase().replace(/[\s-]+/g, "_")] ?? {
    label: s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
    icon: "•",
    tone: "neutral" as const,
    meaning: "",
  };
export const statusProblems = (): string[] =>
  Object.entries(STATUS_VOCAB).flatMap(([k, v]) => [
    ...(!v.label.trim() ? [`${k}: no label`] : []),
    ...(!v.icon.trim() ? [`${k}: no icon`] : []),
    ...(v.meaning.trim().length < 5 ? [`${k}: no meaning`] : []),
  ]);
/** UX014 */
export const KEYMAP = [
  { keys: "Tab / Shift+Tab", does: "Move to the next / previous control", scope: "everywhere" },
  { keys: "Enter / Space", does: "Activate the focused button or link", scope: "everywhere" },
  {
    keys: "Esc",
    does: "Close a dialog or drawer and return focus to what opened it",
    scope: "dialogs",
  },
  { keys: "Alt+S", does: "Skip to main content", scope: "everywhere" },
  { keys: "Alt+M", does: "Jump to the main menu", scope: "everywhere" },
  { keys: "Alt+/", does: "Focus the search box", scope: "everywhere" },
  { keys: "?", does: "Open help and the shortcut list", scope: "everywhere" },
  {
    keys: "Arrow keys",
    does: "Move between tabs, menu items and radio options",
    scope: "tabs, menus",
  },
];
export function dialogProblems(file: string, src: string): string[] {
  if (!/role=["']dialog["']|role=\{?["']alertdialog/.test(src)) return [];
  const out: string[] = [];
  if (!/aria-modal/.test(src)) out.push(`${file}: dialog has no aria-modal.`);
  if (!/aria-label|aria-labelledby/.test(src)) out.push(`${file}: dialog has no accessible name.`);
  if (!/Escape/.test(src) && !/useFocusTrap|useDialogKeys/.test(src))
    out.push(`${file}: dialog cannot be closed with Esc.`);
  if (!/autoFocus|\.focus\(|useFocusTrap|useDialogKeys|focusFirst/.test(src))
    out.push(`${file}: dialog does not move focus inside.`);
  return out;
}
/** UX017/018 */
export const ROUTE_HELP: { prefix: string; query: string; title: string }[] = [
  { prefix: "/student/assignments", query: "submit assignment", title: "Submitting an assignment" },
  { prefix: "/student/exams", query: "take exam quiz", title: "Taking an exam" },
  {
    prefix: "/student/courses",
    query: "course navigation lessons",
    title: "Finding your course content",
  },
  { prefix: "/student/timetable", query: "calendar timetable", title: "Your calendar" },
  { prefix: "/student/appeals", query: "appeal result", title: "Appealing a result" },
  { prefix: "/student/support", query: "support ticket help", title: "Getting support" },
  {
    prefix: "/student/accessibility",
    query: "accessibility settings",
    title: "Accessibility settings",
  },
  { prefix: "/trainer", query: "trainer course design", title: "Running your courses" },
  { prefix: "/admin", query: "administrator operations", title: "Administration" },
];
export const helpQueryFor = (route: string) =>
  [...ROUTE_HELP]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find(
      (r) => route === r.prefix || route.startsWith(r.prefix + "/") || route.startsWith(r.prefix),
    ) ?? { prefix: "/", query: "getting started", title: "Getting started" };
export const TIPS: { key: string; prefix: string; roles: string[]; title: string; body: string }[] =
  [
    {
      key: "dash-calendar",
      prefix: "/student/dashboard",
      roles: ["STUDENT"],
      title: "Your calendar",
      body: "Open the calendar to see deadlines, classes and exams in one place, and add your own study sessions.",
    },
    {
      key: "assign-draft",
      prefix: "/student/assignments",
      roles: ["STUDENT"],
      title: "Drafts are saved",
      body: "You can save a draft and come back; submit only when you are ready.",
    },
    {
      key: "help-key",
      prefix: "/",
      roles: ["STUDENT", "TRAINER", "PROGRAMME_COORDINATOR", "REGISTRAR"],
      title: "Press ? for help",
      body: "Press the ? key anywhere to see help for the page you are on and the keyboard shortcuts.",
    },
    {
      key: "trainer-gradebook",
      prefix: "/trainer/gradebook",
      roles: ["TRAINER"],
      title: "Marking queue",
      body: "Oldest work is shown first so nobody waits longest.",
    },
  ];
export const tipsFor = (route: string, role: string, seen: Set<string>) =>
  TIPS.filter(
    (t) =>
      (route === t.prefix || route.startsWith(t.prefix === "/" ? "/" : t.prefix)) &&
      t.roles.includes(role) &&
      !seen.has(t.key),
  ).slice(0, 2);
/** UX021 */
export const CACHE_POLICY: { prefix: string; ttlSeconds: number; note: string }[] = [
  { prefix: "/registry-onb39/articles", ttlSeconds: 300, note: "Help text changes rarely." },
  { prefix: "/registry-lms38/terminology", ttlSeconds: 600, note: "Labels." },
  { prefix: "/registry-lms38/public-config", ttlSeconds: 60, note: "Maintenance banner." },
  { prefix: "/registry-ux40/date-time", ttlSeconds: 600, note: "Format settings." },
  { prefix: "/registry-ux40/status-vocabulary", ttlSeconds: 3600, note: "Static." },
  { prefix: "/registry-cal40/agenda", ttlSeconds: 30, note: "Calendar, short." },
];
export const NEVER_CACHE = [
  /^\/auth/,
  /^\/exams/,
  /^\/fees|^\/finance|^\/payments/,
  /^\/notifications/,
  /^\/registry-(ux|cal)40\/(study|reminders|revision)/,
];
export const cacheTtlFor = (path: string): number => {
  const p = path.split("?")[0];
  if (NEVER_CACHE.some((r) => r.test(p))) return 0;
  return CACHE_POLICY.find((c) => p.startsWith(c.prefix))?.ttlSeconds ?? 0;
};
export const cachePolicyProblems = (): string[] =>
  CACHE_POLICY.filter(
    (c) => NEVER_CACHE.some((r) => r.test(c.prefix)) || c.ttlSeconds < 1 || c.ttlSeconds > 86_400,
  ).map((c) => `${c.prefix}: ttl or prefix not allowed`);
/** UX022 */
export const SENSITIVE_FIELD = /pass(word)?|pin|secret|token|otp|card|cvv|national.?id|id.?number/i;
export const DRAFT_TTL_HOURS = 24;
export const draftKey = (form: string, userId: string) =>
  `kv-draft:${form.replace(/[^\w-]/g, "")}:${userId.slice(0, 12)}`;
export const draftProblem = (form: string, fields: Record<string, unknown>): string | null =>
  /[^\w-]/.test(form) || !form
    ? "Form id: letters, digits, - and _."
    : Object.keys(fields).some((k) => SENSITIVE_FIELD.test(k))
      ? "Passwords, PINs and ID numbers are never kept in a draft."
      : JSON.stringify(fields).length > 200_000
        ? "Draft too large."
        : null;
export const stripSensitive = <T extends Record<string, unknown>>(f: T): Partial<T> =>
  Object.fromEntries(Object.entries(f).filter(([k]) => !SENSITIVE_FIELD.test(k))) as Partial<T>;
export const draftExpired = (savedAt: number, now: number, ttl = DRAFT_TTL_HOURS) =>
  now - savedAt > ttl * 3_600_000;
/** UX023 */
export const URGENT = /deadline|overdue|exam|locked|failed|suspend|security|maintenance|starts in/i;
export const politenessOf = (n: { title: string; body: string }): "assertive" | "polite" =>
  URGENT.test(n.title) ? "assertive" : "polite";
export const spokenText = (n: { title: string; body: string }) =>
  `${n.title.replace(/[^\w\s.,:;!?'-]/g, "").trim()}. ${n.body.replace(/\s+/g, " ").slice(0, 160)}`.trim();
/** UX024 */
export const TERM_PAIRS: { avoid: RegExp; prefer: string; why: string }[] = [
  { avoid: /\bLog ?in\b(?! page)/, prefer: "Sign in", why: "The product says Sign in everywhere." },
  { avoid: /\bLog ?out\b|\bLogout\b/, prefer: "Sign out", why: "Pairs with Sign in." },
  {
    avoid: /\bLecturers?\b|\bInstructors?\b/,
    prefer: "Trainer",
    why: "The college's staff role is Trainer.",
  },
  { avoid: /\bE-mail\b/, prefer: "Email", why: "One spelling." },
  { avoid: /\bSign-in\b/, prefer: "Sign in", why: "No hyphen." },
  { avoid: /\bPupils?\b/, prefer: "Learner or Student", why: "Not a school." },
];
export function termViolations(file: string, src: string) {
  const out: { file: string; line: number; found: string; prefer: string }[] = [];
  src.split("\n").forEach((raw, i) => {
    const l = raw.trim();
    if (
      !l ||
      l.startsWith("//") ||
      l.startsWith("import ") ||
      l.startsWith("*") ||
      l.startsWith("/*")
    )
      return;
    const visible = [
      ...l.matchAll(/"([^"\n]{2,})"|'([^'\n]{2,})'|`([^`\n]{2,})`|>([^<>{}\n]{2,})</g),
    ]
      .map((m) => m[1] ?? m[2] ?? m[3] ?? m[4])
      .filter((t) => /\s/.test(t) || /^[A-Z]/.test(t))
      .filter(
        (t) =>
          !t.startsWith("/") &&
          !/^[\w.-]+\.(tsx?|css|json)$/.test(t) &&
          !/^(Bearer|application)/.test(t),
      );
    for (const t of visible)
      for (const p of TERM_PAIRS) {
        const m = p.avoid.exec(t);
        if (m) out.push({ file, line: i + 1, found: m[0], prefer: p.prefer });
      }
  });
  return out;
}
/** UX025 */
export function usabilityMetrics(
  tasks: { completed: boolean; seconds: number | null; errors: number }[],
) {
  const n = tasks.length,
    done = tasks.filter((t) => t.completed),
    times = done
      .map((t) => t.seconds)
      .filter((x): x is number => x != null)
      .sort((a, b) => a - b),
    med = times.length
      ? times.length % 2
        ? times[(times.length - 1) / 2]
        : (times[times.length / 2 - 1] + times[times.length / 2]) / 2
      : null;
  return {
    tasks: n,
    completionRatePct: n ? Math.round((done.length / n) * 100) : 0,
    medianSeconds: med,
    errorsPerTask: n ? Math.round((tasks.reduce((a, t) => a + t.errors, 0) / n) * 10) / 10 : 0,
    verdict: !n
      ? "no_data"
      : done.length / n >= 0.8
        ? "usable"
        : done.length / n >= 0.5
          ? "needs_work"
          : "failing",
  };
}
export const SESSION_FLOW: Record<string, string[]> = {
  planned: ["running", "cancelled"],
  running: ["done", "cancelled"],
  done: [],
  cancelled: [],
};
export const sessionProblem = (s: { title: string; participantRole: string }): string | null =>
  s.title.trim().length < 5
    ? "Give the session a title."
    : !s.participantRole.trim()
      ? "Say which role the participant has."
      : null;
/** Which files must use a shared UI piece. Checked against the source when it is present. */
export const GUARDED_FORMS = [
  "pages/student/StudentSupport.tsx",
  "pages/student/StudentAppeals.tsx",
  "pages/student/StudentResearch.tsx",
  "pages/trainer/TrainerQuizBuilder.tsx",
  "pages/trainer/TrainerLessonBuilder.tsx",
  "pages/admin/AdminAppeals.tsx",
];
export const hasMarker = (src: string, ...markers: string[]) =>
  markers.every((m) => src.includes(m));
