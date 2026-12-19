// B3 APP-010 — pure rules for the versioned data-protection notice.
export type NoticeDraft = { title: string; summary: string; body: string; changeNote: string };

export function noticeProblem(d: NoticeDraft, hasPrevious: boolean): string | null {
  if (d.title.trim().length < 5) return "Give the notice a title of at least 5 characters.";
  if (d.summary.trim().length < 30)
    return "Write a plain-language summary of at least 30 characters. Applicants read this first.";
  if (d.summary.trim().length > 600)
    return "Keep the summary under 600 characters. Put the detail in the full text.";
  if (d.body.trim().length < 200)
    return "The full notice needs at least 200 characters: who collects the data, why, how long it is kept, and the applicant's rights.";
  if (hasPrevious && d.changeNote.trim().length < 10)
    return "Say what changed from the last version (at least 10 characters). Applicants see this.";
  return null;
}

/** The sections the Data Protection Act expects a notice to cover; used to warn the publisher, not to block. */
export const EXPECTED_TOPICS: { key: string; label: string; words: string[] }[] = [
  {
    key: "controller",
    label: "Who is responsible for the data",
    words: ["controller", "college", "we are", "responsible"],
  },
  {
    key: "purpose",
    label: "Why the data is collected",
    words: ["purpose", "in order to", "we use", "used to"],
  },
  {
    key: "retention",
    label: "How long it is kept",
    words: ["retain", "retention", "kept for", "months", "years"],
  },
  {
    key: "rights",
    label: "The applicant's rights",
    words: ["right to", "access", "correct", "object", "withdraw"],
  },
  {
    key: "contact",
    label: "Who to contact",
    words: ["contact", "data protection officer", "dpo", "@"],
  },
];

export function missingTopics(body: string): string[] {
  const text = body.toLowerCase();
  return EXPECTED_TOPICS.filter((t) => !t.words.some((w) => text.includes(w))).map((t) => t.label);
}

export type AckState = { currentVersion: number | null; acknowledgedVersion: number | null };
export const needsAcknowledgement = (s: AckState): boolean =>
  s.currentVersion !== null &&
  (s.acknowledgedVersion === null || s.acknowledgedVersion < s.currentVersion);

export function coverage(applicants: number, acknowledged: number): number {
  return applicants === 0 ? 100 : Math.round((acknowledged / applicants) * 100);
}
