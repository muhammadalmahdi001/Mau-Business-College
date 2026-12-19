// B2 ADS-009 / ADS-010 / APP-006 / APP-007 — admission offers. Pure.
export const OFFER_VALID_DAYS = 14;
export const INTAKE_KEY = /^\d{4}-(JAN|MAY|SEP)$/;
export const ACTIVE_OFFER = ["issued", "accepted"] as const;

export function intakeLabel(key: string): string {
  const [year, m] = key.split("-");
  const month =
    ({ JAN: "January", MAY: "May", SEP: "September" } as Record<string, string>)[m] ?? m;
  return `${month} ${year} intake`;
}

export function nextIntakeKeys(now: Date, count = 4): string[] {
  const out: string[] = [];
  const slots: [string, number][] = [
    ["JAN", 0],
    ["MAY", 4],
    ["SEP", 8],
  ];
  for (let y = now.getFullYear(); out.length < count; y++) {
    for (const [k, m] of slots) {
      if (new Date(y, m, 28).getTime() >= now.getTime() && out.length < count)
        out.push(`${y}-${k}`);
    }
  }
  return out;
}

export function defaultExpiry(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + OFFER_VALID_DAYS * 86_400_000);
}

export function offerProblem(input: {
  applicationStatus: string;
  closed: boolean;
  activeOffer: boolean;
  intakeKey: string;
  expiresAt: Date;
  now: Date;
}): string | null {
  if (input.closed) return "This application is closed.";
  if (input.applicationStatus !== "ADMITTED")
    return "Only an admitted application can receive an offer. Admit it first.";
  if (input.activeOffer)
    return "This applicant already has a live offer. Withdraw it before issuing a new one.";
  if (!INTAKE_KEY.test(input.intakeKey)) return "Choose an intake such as 2027-JAN.";
  if (input.expiresAt.getTime() <= input.now.getTime())
    return "The reply date must be in the future.";
  return null;
}

export function respondProblem(input: {
  offerStatus: string;
  expiresAt: Date;
  now: Date;
  decision: string;
}): string | null {
  if (input.decision !== "accept" && input.decision !== "decline")
    return "Choose accept or decline.";
  if (input.offerStatus !== "issued")
    return `This offer is ${input.offerStatus}, so it can no longer be answered.`;
  if (input.expiresAt.getTime() <= input.now.getTime())
    return "This offer has expired. Contact admissions.";
  return null;
}

export const isExpired = (status: string, expiresAt: Date, now: Date) =>
  status === "issued" && expiresAt.getTime() <= now.getTime();

export type LetterInput = {
  applicantName: string;
  refNumber: string;
  programmeName: string;
  qualificationLevel: string;
  studyMode: string;
  intakeKey: string;
  conditions: string[];
  expiresAt: Date;
  issuedAt: Date;
  version: number;
  collegeName: string;
};

/** Plain-text offer letter. Fees are deliberately not stated: the finance module owns them. */
export function renderLetter(i: LetterInput): string {
  const lines = [
    `${i.collegeName}`,
    `Offer of admission — reference ${i.refNumber} (letter ${i.version})`,
    `Date: ${i.issuedAt.toDateString()}`,
    "",
    `Dear ${i.applicantName},`,
    "",
    `We are pleased to offer you a place on ${i.programmeName} (${i.qualificationLevel}), ${i.studyMode.toLowerCase()} study, for the ${intakeLabel(i.intakeKey)}.`,
    "",
    "This offer is subject to the following conditions:",
    ...(i.conditions.length
      ? i.conditions.map((c, n) => `  ${n + 1}. ${c}`)
      : ["  1. Verification of the documents you submitted."]),
    "",
    "Fees are as set out in the published fee schedule for your programme.",
    `Please accept or decline this offer in your applicant portal by ${i.expiresAt.toDateString()}. After that date the place is released to other applicants.`,
    "",
    "Yours sincerely,",
    "The Admissions Office",
  ];
  return lines.join("\n");
}
