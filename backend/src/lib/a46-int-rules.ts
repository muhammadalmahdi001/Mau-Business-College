// A46 INT — pure rules for the proctoring contract: signed launch tokens, the allowed-browser check, the privacy policy for a proctored sitting and the notice built from it, consent versions, result minimisation and retention, and alternatives to proctoring. No Prisma here.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const eq = (a: string, b: string) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const newJti = () => randomBytes(16).toString("hex");

/* ---------- INT024 launch token and browser check ---------- */
export type LaunchClaims = { jti: string; aid: string; uid: string; exp: number; iat: number };
export function signLaunch(secret: string, c: LaunchClaims): string {
  const body = b64(JSON.stringify(c));
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
export function verifyLaunch(
  secret: string,
  token: string,
  nowSec: number,
): { ok: true; claims: LaunchClaims } | { ok: false; reason: string } {
  const [body, sig] = (token ?? "").split(".");
  if (!body || !sig) return { ok: false, reason: "malformed" };
  if (!eq(sig, createHmac("sha256", secret).update(body).digest("base64url")))
    return { ok: false, reason: "bad_signature" };
  let c: LaunchClaims;
  try {
    c = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!c.jti || !c.aid || !c.uid || !Number.isFinite(c.exp))
    return { ok: false, reason: "malformed" };
  if (c.exp < nowSec) return { ok: false, reason: "expired" };
  return { ok: true, claims: c };
}
export const LAUNCH_TTL_SEC = 600;
export const launchClaims = (
  jti: string,
  aid: string,
  uid: string,
  nowSec: number,
  ttl = LAUNCH_TTL_SEC,
): LaunchClaims => ({ jti, aid, uid, iat: nowSec, exp: nowSec + ttl });
/** Safe Exam Browser sends sha256(page address + config key) in X-SafeExamBrowser-ConfigKeyHash; the server recomputes it for each allowed key. */
export const sebHash = (url: string, configKey: string) =>
  createHash("sha256")
    .update(url + configKey)
    .digest("hex");
export const BROWSERS = ["seb", "lockdown", "none"] as const;
export type BrowserCheck = { ok: boolean; browser: string; reason: string | null };
export function checkBrowser(i: {
  userAgent: string;
  url: string;
  headerHash?: string | null;
  allowed: string[];
  configKeys: string[];
}): BrowserCheck {
  const allowed = i.allowed.length ? i.allowed : ["seb"];
  if (allowed.includes("none")) return { ok: true, browser: "any", reason: null };
  const ua = i.userAgent ?? "";
  if (allowed.includes("seb") && /SEB(\/|\s)/i.test(ua)) {
    if (!i.configKeys.length) return { ok: true, browser: "seb", reason: null };
    const ok =
      !!i.headerHash &&
      i.configKeys.some((k) => eq(sebHash(i.url, k), i.headerHash!.toLowerCase()));
    return ok
      ? { ok: true, browser: "seb", reason: null }
      : {
          ok: false,
          browser: "seb",
          reason: "The browser's settings key does not match the exam's approved settings.",
        };
  }
  if (allowed.includes("lockdown") && /LockDown/i.test(ua))
    return { ok: true, browser: "lockdown", reason: null };
  return {
    ok: false,
    browser: "other",
    reason: `This exam must be opened in an approved exam browser (${allowed.join(" or ")}).`,
  };
}
export type ProctorResult = {
  jti: string;
  status: "completed" | "terminated" | "failed";
  flags?: { type: string; at?: string; severity?: string }[];
  durationSec?: number;
  recordingRef?: string;
  videoRef?: string;
  audioRef?: string;
  screenRef?: string;
  keystrokeLogRef?: string;
};
export function resultProblem(r: unknown): string | null {
  const o = r as ProctorResult;
  if (!o || typeof o !== "object") return "Result must be an object.";
  if (typeof o.jti !== "string" || !o.jti) return "Result needs the session id (jti).";
  if (!["completed", "terminated", "failed"].includes(o.status))
    return "Status must be completed, terminated or failed.";
  if (o.flags && (!Array.isArray(o.flags) || o.flags.length > 500))
    return "Flags must be a list of at most 500.";
  if (o.durationSec != null && !(o.durationSec >= 0)) return "Duration must be zero or more.";
  return null;
}
export const sessionTransition = (from: string, to: string): string | null => {
  const ok: Record<string, string[]> = {
    issued: ["launched", "expired", "completed", "terminated", "failed"],
    launched: ["completed", "terminated", "failed", "expired"],
  };
  return ok[from]?.includes(to) ? null : `A ${from} session cannot become ${to}.`;
};

/* ---------- INT026 privacy policy ---------- */
export type ProctorPolicy = {
  required: boolean;
  captureVideo: boolean;
  captureAudio: boolean;
  captureScreen: boolean;
  captureKeystrokes: boolean;
  retentionDays: number;
  viewerRoles: string[];
  allowedBrowsers: string[];
  browserKeys: string[];
  version: number;
};
export const VIEWER_ROLES_ALLOWED = [
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
export const defaultPolicy = (): ProctorPolicy => ({
  required: false,
  captureVideo: false,
  captureAudio: false,
  captureScreen: false,
  captureKeystrokes: false,
  retentionDays: 30,
  viewerRoles: ["EXAMINATION_OFFICER"],
  allowedBrowsers: ["seb"],
  browserKeys: [],
  version: 1,
});
export function policyProblem(p: Partial<ProctorPolicy>): string | null {
  if (
    p.retentionDays != null &&
    (!Number.isInteger(p.retentionDays) || p.retentionDays < 1 || p.retentionDays > 365)
  )
    return "Keep recordings between 1 and 365 days.";
  if ((p.captureVideo || p.captureAudio || p.captureScreen) && (p.retentionDays ?? 30) > 90)
    return "Video, audio and screen recordings may be kept for at most 90 days.";
  if (p.captureKeystrokes && !(p.captureScreen || p.captureVideo))
    return "Keystroke logging is only allowed with another recording on, and is off by default; turn it off unless the examination board requires it.";
  for (const r of p.viewerRoles ?? [])
    if (!(VIEWER_ROLES_ALLOWED as readonly string[]).includes(r))
      return `${r} may not view proctoring records.`;
  if (p.viewerRoles && !p.viewerRoles.length)
    return "Name at least one role that may review recordings.";
  for (const b of p.allowedBrowsers ?? [])
    if (!(BROWSERS as readonly string[]).includes(b)) return `Unknown browser type ${b}.`;
  for (const k of p.browserKeys ?? [])
    if (!/^[a-f0-9]{16,128}$/i.test(k)) return "Browser keys are hexadecimal strings.";
  return null;
}
export const collects = (p: ProctorPolicy): string[] => [
  "browser lock-down check",
  ...(p.captureVideo ? ["webcam video"] : []),
  ...(p.captureAudio ? ["microphone audio"] : []),
  ...(p.captureScreen ? ["screen recording"] : []),
  ...(p.captureKeystrokes ? ["keystroke timing"] : []),
];
/** The plain-language notice a learner reads before a proctored sitting; it states exactly what the policy collects, for how long and who may watch it. */
export function noticeText(p: ProctorPolicy, assessmentTitle: string, version: number): string {
  const c = collects(p);
  const rec = c.filter((x) => x !== "browser lock-down check");
  return [
    `Proctoring notice (version ${version}) for "${assessmentTitle}".`,
    `During this exam we will use: ${c.join(", ")}.`,
    rec.length
      ? `Recordings are kept for ${p.retentionDays} days and then deleted. They are seen only by: ${p.viewerRoles.map((r) => r.toLowerCase().replace(/_/g, " ")).join(", ")}, and every viewing is logged.`
      : "No video, audio or screen recording is made.",
    "Flags raised during the exam are reviewed by a person; no one is penalised by automated decision alone.",
    "If you cannot use this kind of proctoring because of a disability, health, religion, equipment or connectivity, you may ask for an alternative arrangement before the exam. You may also withdraw consent, but then you must sit the exam by an alternative arrangement.",
  ].join("\n\n");
}
export const consentState = (
  currentVersion: number | null,
  accepted: { version: number; withdrawnAt: Date | null }[],
): "none_required" | "accepted" | "needed" | "stale" | "withdrawn" => {
  if (currentVersion == null) return "none_required";
  const hit = accepted.find((a) => a.version === currentVersion);
  if (hit) return hit.withdrawnAt ? "withdrawn" : "accepted";
  return accepted.length ? "stale" : "needed";
};
export const consentMessage = (s: ReturnType<typeof consentState>) =>
  s === "needed"
    ? "Read and accept the proctoring notice before you start."
    : s === "stale"
      ? "The proctoring notice changed. Read and accept the new version before you start."
      : s === "withdrawn"
        ? "You withdrew consent to proctoring. Ask for an alternative arrangement or accept the notice again."
        : null;
/** Removes from a returned result everything the policy does not allow to be collected or the viewer to see. */
export function minimiseResult<T extends Partial<ProctorResult>>(r: T, p: ProctorPolicy): T {
  const o: Record<string, unknown> = { ...r };
  if (!p.captureVideo) delete o.videoRef;
  if (!p.captureAudio) delete o.audioRef;
  if (!p.captureScreen) delete o.screenRef;
  if (!p.captureKeystrokes) delete o.keystrokeLogRef;
  if (!p.captureVideo && !p.captureAudio && !p.captureScreen) delete o.recordingRef;
  return o as T;
}
export const mayViewRecording = (role: string, p: ProctorPolicy) => p.viewerRoles.includes(role);
export const retentionDue = (resultAt: Date, p: ProctorPolicy, now: Date) =>
  now.getTime() - resultAt.getTime() >= p.retentionDays * 86_400_000;
export const RECORDING_KEYS = [
  "recordingRef",
  "videoRef",
  "audioRef",
  "screenRef",
  "keystrokeLogRef",
] as const;
export const stripRecordings = (r: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(r).filter(([k]) => !(RECORDING_KEYS as readonly string[]).includes(k)),
  );

/* ---------- INT028 alternatives ---------- */
export const ALT_KINDS = [
  "in_person_invigilation",
  "invigilator_with_extra_time",
  "oral_viva",
  "assistive_technology_no_recording",
  "adapted_room",
  "offline_paper",
] as const;
export const ALT_REASONS = [
  "disability",
  "health",
  "religion",
  "equipment",
  "connectivity",
  "privacy_other",
] as const;
export function altRequestProblem(i: {
  kind?: string;
  reason: string;
  category?: string;
}): string | null {
  if (i.kind && !(ALT_KINDS as readonly string[]).includes(i.kind))
    return `Choose one of ${ALT_KINDS.join(", ")}.`;
  if (i.reason.trim().length < 10)
    return "Say in a sentence or two why proctoring is a problem for you (at least 10 characters).";
  if (i.reason.length > 1500) return "Keep the reason under 1,500 characters.";
  return null;
}
export function altDecisionProblem(i: {
  decision: string;
  note?: string;
  kind?: string;
}): string | null {
  if (!["approved", "rejected"].includes(i.decision)) return "Decide approved or rejected.";
  if (i.decision === "rejected" && (!i.note || i.note.trim().length < 10))
    return "Give the reason for refusing (at least 10 characters).";
  if (i.decision === "approved" && (!i.kind || !(ALT_KINDS as readonly string[]).includes(i.kind)))
    return `Name the arrangement: ${ALT_KINDS.join(", ")}.`;
  return null;
}
export const altExtraMinutes = (kind: string, base: number) =>
  kind === "invigilator_with_extra_time" || kind === "assistive_technology_no_recording"
    ? Math.round(base * 0.25)
    : 0;
export const altNeedsRoom = (kind: string) =>
  ["in_person_invigilation", "invigilator_with_extra_time", "adapted_room", "oral_viva"].includes(
    kind,
  );
