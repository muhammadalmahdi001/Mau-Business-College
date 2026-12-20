// Human wording for server vocabulary. Nothing here is a catalogue code: these are labels people read.
import { titleCase } from "./format";

export const ROLE_LABEL: Record<string, string> = {
  student: "Learner",
  trainer: "Trainer",
  staff: "Staff",
  registrar: "Registrar",
  admin: "Administrator",
};
export const CLASSIFICATIONS = ["public", "internal", "confidential", "restricted"] as const;
export const CLASS_TONE: Record<string, string> = {
  public: "ok",
  internal: "",
  confidential: "warn",
  restricted: "bad",
};
export const CLASS_HELP: Record<string, string> = {
  public: "Anyone may read it, including outside the college.",
  internal: "Members of the college only.",
  confidential: "Named people and roles only; cannot be shared college-wide.",
  restricted: "Named people only. Highest protection; never offered to external models.",
};

export const LANGUAGES: [string, string][] = [
  ["en", "English"],
  ["sw", "Kiswahili"],
  ["fr", "French"],
  ["ar", "Arabic"],
  ["de", "German"],
  ["es", "Spanish"],
  ["pt", "Portuguese"],
  ["hi", "Hindi"],
  ["zh", "Chinese"],
];
export const LEVELS: [string, string][] = [
  ["novice", "Beginner"],
  ["intermediate", "Intermediate"],
  ["advanced", "Advanced"],
];
export const CITATION_STYLES: [string, string][] = [
  ["apa7", "APA 7th"],
  ["harvard", "Harvard"],
  ["mla9", "MLA 9th"],
  ["ieee", "IEEE"],
  ["chicago", "Chicago"],
  ["vancouver", "Vancouver"],
];

export const MODULE_LABEL: Record<string, string> = {
  chat: "Assistant",
  knowledge: "Knowledge",
  doc: "Documents",
  edu: "Learning",
  res: "Research",
  ana: "Analysis",
  models: "Models",
  platform: "Platform",
};

const FLAG_OVERRIDES: Record<string, string> = {
  "chat.basic": "Assistant conversations",
  "chat.rag": "Answers grounded in the knowledge base",
  "chat.streaming": "Live streaming replies",
  "chat.summaries": "Conversation summaries",
  "knowledge.search": "Knowledge search",
  "models.compare": "Side-by-side model comparison",
};

export function flagLabel(flag: string): string {
  if (FLAG_OVERRIDES[flag]) return FLAG_OVERRIDES[flag];
  const [mod, ...rest] = flag.split(".");
  return `${MODULE_LABEL[mod] || titleCase(mod)} · ${titleCase(rest.join(" "))}`;
}

export function moduleOfFlag(flag: string): string {
  return MODULE_LABEL[flag.split(".")[0]] || titleCase(flag.split(".")[0]);
}

export const STATUS_TONE: Record<string, string> = {
  healthy: "ok",
  running: "ok",
  active: "ok",
  ready: "ok",
  approved: "ok",
  done: "ok",
  completed: "ok",
  resolved: "ok",
  competent: "ok",
  ok: "ok",
  success: "ok",
  succeeded: "ok",
  published: "ok",
  green: "ok",
  open: "warn",
  degraded: "warn",
  pending: "warn",
  draft: "warn",
  queued: "warn",
  paused: "warn",
  acknowledged: "warn",
  amber: "warn",
  in_progress: "warn",
  todo: "mute",
  medium: "warn",
  failed: "bad",
  unhealthy: "bad",
  error: "bad",
  rejected: "bad",
  retired: "mute",
  ignored: "mute",
  dismissed: "mute",
  red: "bad",
  high: "bad",
  stopped: "bad",
  open_circuit: "bad",
  not_yet: "warn",
  closed: "ok",
  low: "ok",
  info: "",
  warning: "warn",
  critical: "bad",
  pass: "ok",
  passed: "ok",
  fail: "bad",
  blocked: "bad",
  unknown: "mute",
  yellow: "warn",
  black: "mute",
  on: "ok",
  off: "mute",
  partial: "warn",
  alive: "ok",
  dead: "bad",
  abandoned: "mute",
  scheduled: "warn",
  cancelled: "mute",
  missed: "bad",
  actioned: "ok",
  reviewed: "ok",
  verified: "ok",
  unverified: "warn",
  fresh: "ok",
  stale: "warn",
  up: "ok",
  down: "bad",
  applied: "ok",
  pinned: "ok",
  new: "warn",
  suspended: "bad",
  invited: "warn",
  inactive: "mute",
  archived: "mute",
};
export function tone(status?: string | null): string {
  return status ? STATUS_TONE[String(status).toLowerCase()] || "" : "";
}

export const PERMISSION_LABEL: Record<string, string> = {
  "platform.admin": "Administer the platform",
  "platform.read": "View platform status",
  "audit.read": "Read the audit trail",
  "models.admin": "Manage models and providers",
  "models.use": "Use models",
  "knowledge.admin": "Administer the knowledge base",
  "knowledge.approve": "Approve knowledge",
  "knowledge.write": "Contribute knowledge",
  "knowledge.read": "Read knowledge",
  "chat.use": "Use the assistant",
  "chat.moderate": "Review assistant feedback",
  "edu.teach": "Teach and author course content",
  "edu.analytics": "See cohort analytics",
  "edu.use": "Learn",
  "doc.use": "Work with documents",
  "doc.admin": "Oversee document access",
  "res.use": "Run research projects",
  "res.admin": "Oversee research",
  "res.archive.publish": "Publish research archives",
  "ana.use": "Analyse data",
  "ana.admin": "Oversee data analysis",
  "memory.institutional.write": "Edit institutional memory",
};
export function moduleName(k: string): string {
  return MODULE_LABEL[k] || titleCase(k);
}
