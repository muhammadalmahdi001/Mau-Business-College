// A63 ACC — every route of /registry-acc42 written out in full so each call is a plain path the register can see.
const get = (path: string) => path;
const send = (path: string, _method: "POST" | "PUT" | "DELETE") => path;

export type AuditKey =
  | "keyboard"
  | "reader"
  | "structure"
  | "alt"
  | "labels"
  | "focus"
  | "contrast"
  | "motion"
  | "login"
  | "mobile"
  | "media"
  | "tables"
  | "notices";

export type AuditInfo = {
  id: AuditKey;
  title: string;
  asks: string;
  path: string;
  pages: boolean;
};

export const AUDITS: AuditInfo[] = [
  {
    id: "keyboard",
    title: "Keyboard use",
    asks: "Can every button, link and form be reached and used without a mouse?",
    path: get("/registry-acc42/audit/keyboard"),
    pages: true,
  },
  {
    id: "reader",
    title: "Screen readers",
    asks: "Do pages tell a screen reader what things are and what they do?",
    path: get("/registry-acc42/audit/screen-reader"),
    pages: true,
  },
  {
    id: "structure",
    title: "Headings and page layout",
    asks: "Does each page have a sensible outline of headings and landmarks?",
    path: get("/registry-acc42/audit/structure"),
    pages: true,
  },
  {
    id: "alt",
    title: "Picture descriptions",
    asks: "Does every picture that carries meaning have a text description?",
    path: get("/registry-acc42/audit/alt-text"),
    pages: true,
  },
  {
    id: "labels",
    title: "Form labels",
    asks: "Does every box people type in say what it is for?",
    path: get("/registry-acc42/audit/form-labels"),
    pages: true,
  },
  {
    id: "focus",
    title: "Visible focus",
    asks: "Can you always see where you are when you tab through a page?",
    path: get("/registry-acc42/audit/focus"),
    pages: true,
  },
  {
    id: "contrast",
    title: "Colour contrast",
    asks: "Is text easy enough to read against its background?",
    path: get("/registry-acc42/audit/contrast"),
    pages: false,
  },
  {
    id: "motion",
    title: "Reduced motion",
    asks: "Do animations stop for people who ask for less movement?",
    path: get("/registry-acc42/audit/motion"),
    pages: true,
  },
  {
    id: "login",
    title: "Signing in",
    asks: "Can people sign in without puzzles, timers or memorising?",
    path: get("/registry-acc42/audit/authentication"),
    pages: false,
  },
  {
    id: "mobile",
    title: "Phones and touch",
    asks: "Are targets big enough and does everything work when zoomed?",
    path: get("/registry-acc42/audit/mobile"),
    pages: true,
  },
  {
    id: "media",
    title: "Video and audio players",
    asks: "Do players have captions, controls and no surprise sound?",
    path: get("/registry-acc42/audit/media"),
    pages: true,
  },
  {
    id: "tables",
    title: "Tables and charts",
    asks: "Do tables have headers and charts have a text version?",
    path: get("/registry-acc42/audit/tables"),
    pages: true,
  },
  {
    id: "notices",
    title: "Messages and alerts",
    asks: "Are messages announced to people who cannot see them?",
    path: get("/registry-acc42/audit/notifications"),
    pages: true,
  },
];

export const A = {
  contrastCheck: get("/registry-acc42/contrast/check"),
  chartText: send("/registry-acc42/chart-description", "POST"),
  altMissing: get("/registry-acc42/alt-text/missing"),
  mediaGaps: get("/registry-acc42/media-gaps"),
  docGuide: get("/registry-acc42/documents/guide"),
  docCheck: send("/registry-acc42/documents/check", "POST"),
  docHistory: get("/registry-acc42/documents/history"),
  text: get("/registry-acc42/text-presentation"),
  saveText: send("/registry-acc42/text-presentation", "PUT"),
  resetText: send("/registry-acc42/text-presentation", "DELETE"),
  motion: get("/registry-acc42/motion"),
  altFormatPending: get("/registry-acc42/alternative-format/pending"),
  whoSaw: get("/registry-acc42/accommodations/who-saw-mine"),
  accessLog: get("/registry-acc42/accommodations/access-log"),
  accessSummary: get("/registry-acc42/accommodations/access-summary"),
  issueCategories: get("/registry-acc42/issues/categories"),
  reportIssue: send("/registry-acc42/issues", "POST"),
  myIssues: get("/registry-acc42/issues/mine"),
  issues: get("/registry-acc42/issues"),
  tasks: get("/registry-acc42/tasks"),
  taskSummary: get("/registry-acc42/tasks/summary"),
  atMatrix: get("/registry-acc42/at/matrix"),
  atRecord: send("/registry-acc42/at/results", "POST"),
  atResults: get("/registry-acc42/at/results"),
  atCoverage: get("/registry-acc42/at/coverage"),
  atRaise: send("/registry-acc42/at/raise-failures", "POST"),
  wcagRun: send("/registry-acc42/wcag/run", "POST"),
  wcagLatest: get("/registry-acc42/wcag/latest"),
  wcagHistory: get("/registry-acc42/wcag/history"),
  report: get("/registry-acc42/report"),
  shape: send("/registry-acc42/notification/shape", "POST"),
  setAlt: (lessonId: string, blockId: string) =>
    send(`/registry-acc42/alt-text/${lessonId}/${blockId}`, "PUT"),
  alternatives: (lessonId: string) => get(`/registry-acc42/lessons/${lessonId}/alternatives`),
  captions: (lessonId: string) => send(`/registry-acc42/lessons/${lessonId}/captions`, "PUT"),
  captionCheck: (lessonId: string) =>
    send(`/registry-acc42/lessons/${lessonId}/captions/check`, "POST"),
  transcript: (lessonId: string) => send(`/registry-acc42/lessons/${lessonId}/transcript`, "PUT"),
  describeAudio: (lessonId: string) =>
    send(`/registry-acc42/lessons/${lessonId}/audio-description`, "PUT"),
  language: (lessonId: string) => send(`/registry-acc42/lessons/${lessonId}/language`, "PUT"),
  coverage: (lessonId: string) => get(`/registry-acc42/lessons/${lessonId}/language-coverage`),
  playback: (lessonId: string) => get(`/registry-acc42/lessons/${lessonId}/playback`),
  publish: (id: string) => send(`/registry-acc42/alternatives/${id}/publish`, "POST"),
  unpublish: (id: string) => send(`/registry-acc42/alternatives/${id}/unpublish`, "POST"),
  removeAlt: (id: string) => send(`/registry-acc42/alternatives/${id}`, "DELETE"),
  preset: (id: string) => get(`/registry-acc42/text-presentation/preset/${id}`),
  arrange: (examId: string, studentId: string) =>
    send(`/registry-acc42/exams/${examId}/arrangements/${studentId}`, "POST"),
  decideArrangement: (id: string) => send(`/registry-acc42/arrangements/${id}/decide`, "POST"),
  myArrangements: (examId: string) => get(`/registry-acc42/exams/${examId}/my-arrangements`),
  roster: (examId: string) => get(`/registry-acc42/exams/${examId}/arrangement-roster`),
  askFormat: (assessmentId: string) =>
    send(`/registry-acc42/assessments/${assessmentId}/alternative-format`, "POST"),
  formatFor: (assessmentId: string) =>
    get(`/registry-acc42/assessments/${assessmentId}/alternative-format`),
  decideFormat: (id: string) => send(`/registry-acc42/alternative-format/${id}/decide`, "POST"),
  moveIssue: (id: string) => send(`/registry-acc42/issues/${id}/move`, "POST"),
  addTask: (issueId: string) => send(`/registry-acc42/issues/${issueId}/tasks`, "POST"),
  advanceTask: (id: string) => send(`/registry-acc42/tasks/${id}/advance`, "POST"),
};
