// B3 ADS-011 / APP-009 — pure rules for applicant communication: merge fields, audience, channel plan, SMS size.
import { channelsFor, type Prefs, type Topic } from "./comm-preference-rules.js";

export const MERGE_FIELDS = [
  { key: "name", label: "Applicant name" },
  { key: "reference", label: "Application reference" },
  { key: "programme", label: "Programme" },
  { key: "college", label: "College name" },
] as const;
export const TOPICS: { id: Topic; label: string }[] = [
  { id: "status_updates", label: "Application updates" },
  { id: "offers", label: "Offers" },
  { id: "reminders", label: "Reminders" },
  { id: "support", label: "Support replies" },
];
export const STATUSES = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "WAITLISTED",
  "ADMITTED",
  "REJECTED",
  "REGISTERED",
] as const;
export const SMS_SEGMENT = 160;

export type Person = { name: string; reference: string; programme: string };
export const renderTemplate = (text: string, p: Person, college: string): string =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) =>
    k === "name"
      ? p.name
      : k === "reference"
        ? p.reference
        : k === "programme"
          ? p.programme
          : k === "college"
            ? college
            : m,
  );

export const unknownFields = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)]
      .map((m) => m[1])
      .filter((k) => !MERGE_FIELDS.some((f) => f.key === k)),
  ),
];

export type Draft = { name: string; topic: string; subject: string; body: string };
export function draftProblem(d: Draft): string | null {
  if (!TOPICS.some((t) => t.id === d.topic)) return "Choose what the message is about.";
  if (d.subject.trim().length < 3) return "Give the message a subject.";
  if (d.body.trim().length < 20) return "Write the message (at least 20 characters).";
  if (d.body.length > 2000) return "Keep the message under 2,000 characters.";
  const bad = unknownFields(`${d.subject} ${d.body}`);
  if (bad.length)
    return `Unknown merge field${bad.length > 1 ? "s" : ""}: ${bad.map((b) => `{{${b}}}`).join(", ")}.`;
  return null;
}

export type Audience = { programmeId?: string; statuses: string[]; intakeNote?: string };
export function audienceProblem(a: Audience): string | null {
  if (!a.statuses.length) return "Choose at least one application status to write to.";
  if (a.statuses.some((s) => !(STATUSES as readonly string[]).includes(s)))
    return "One of the statuses is not valid.";
  return null;
}

export type Recipient = {
  applicationId: string;
  email: string;
  phone: string;
  prefs: Prefs;
  person: Person;
};
export type PlannedSend = { applicationId: string; channels: string[]; skipped: string | null };

export function planFor(r: Recipient, topic: Topic): PlannedSend {
  const channels = channelsFor(r.prefs, topic, !!r.email, !!r.phone);
  const external = channels.filter((c) => c !== "portal");
  return {
    applicationId: r.applicationId,
    channels,
    skipped: external.length === 0 ? "Applicant keeps this topic to the portal inbox" : null,
  };
}

export function preview(recipients: Recipient[], topic: Topic) {
  const plans = recipients.map((r) => planFor(r, topic));
  return {
    recipients: recipients.length,
    email: plans.filter((p) => p.channels.includes("email")).length,
    sms: plans.filter((p) => p.channels.includes("sms")).length,
    portalOnly: plans.filter((p) => p.skipped).length,
  };
}

export const smsText = (subject: string, body: string) => `${subject}: ${body}`.slice(0, 320);
export const smsSegments = (t: string) => Math.max(1, Math.ceil(t.length / SMS_SEGMENT));
export const RETRY_LIMIT = 3;
export const canRetry = (d: { status: string; attempts: number }) =>
  d.status === "failed" && d.attempts < RETRY_LIMIT;
export const MAX_AUDIENCE = 500;
