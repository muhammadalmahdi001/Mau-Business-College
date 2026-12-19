// B2 APP-001 / APP-002 — what stage an application is at and what the applicant should do next. Pure.
export type ProgressInput = {
  status: string; // ApplicationStatus
  missingRequiredDocs: number;
  needsReplacementDocs: number;
  openInfoRequests: number;
  offerStatus: string | null; // latest offer status
  offerExpiresAt: Date | null;
  closureKind: string | null;
  openAppeal: boolean;
  now: Date;
};

export type StepState = "done" | "current" | "todo" | "blocked";
export type Step = { id: string; label: string; state: StepState; note?: string };
export type NextAction = {
  title: string;
  detail: string;
  screen: "documents" | "info" | "offer" | "decision" | "appeal" | "none";
};

export const STEP_IDS = [
  "submitted",
  "documents",
  "review",
  "decision",
  "offer",
  "enrolment",
] as const;

export function buildSteps(i: ProgressInput): Step[] {
  const closed = !!i.closureKind;
  const decided = ["ADMITTED", "REJECTED", "WAITLISTED", "REGISTERED"].includes(i.status);
  const docsOk = i.missingRequiredDocs === 0 && i.needsReplacementDocs === 0;
  const steps: Step[] = [
    { id: "submitted", label: "Application submitted", state: "done" },
    {
      id: "documents",
      label: "Documents complete",
      state: docsOk ? "done" : "current",
      note: docsOk
        ? undefined
        : `${i.missingRequiredDocs} missing, ${i.needsReplacementDocs} to replace`,
    },
    {
      id: "review",
      label: "Admissions review",
      state: decided
        ? "done"
        : i.openInfoRequests > 0
          ? "blocked"
          : i.status === "UNDER_REVIEW"
            ? "current"
            : docsOk
              ? "current"
              : "todo",
      note: i.openInfoRequests > 0 ? "Waiting for the information you were asked for" : undefined,
    },
    {
      id: "decision",
      label: "Decision",
      state: decided ? "done" : "todo",
      note: decided ? decisionWord(i.status) : undefined,
    },
    { id: "offer", label: "Offer of admission", state: offerState(i, decided), note: offerNote(i) },
    {
      id: "enrolment",
      label: "Enrolment",
      state: i.status === "REGISTERED" ? "done" : i.offerStatus === "accepted" ? "current" : "todo",
    },
  ];
  if (closed)
    return steps.map((s) =>
      s.state === "done"
        ? s
        : { ...s, state: "blocked" as const, note: s.note ?? "Application closed" },
    );
  return steps;
}

function decisionWord(status: string): string {
  if (status === "ADMITTED" || status === "REGISTERED") return "Admitted";
  if (status === "WAITLISTED") return "Waitlisted";
  return "Not successful";
}

function offerState(i: ProgressInput, decided: boolean): StepState {
  if (!decided || i.status === "REJECTED") return "todo";
  if (i.status === "WAITLISTED") return "todo";
  if (i.offerStatus === "accepted" || i.status === "REGISTERED") return "done";
  if (i.offerStatus === "declined" || i.offerStatus === "expired" || i.offerStatus === "withdrawn")
    return "blocked";
  return "current";
}

function offerNote(i: ProgressInput): string | undefined {
  if (i.offerStatus === "issued" && i.offerExpiresAt)
    return `Reply by ${i.offerExpiresAt.toDateString()}`;
  if (i.offerStatus === "declined") return "You declined the offer";
  if (i.offerStatus === "expired") return "The offer expired";
  if (i.offerStatus === "withdrawn") return "The offer was withdrawn";
  return undefined;
}

/** The single most useful thing the applicant can do right now, in priority order. */
export function nextAction(i: ProgressInput): NextAction {
  if (i.closureKind)
    return {
      title: "This application is closed",
      detail: "You can still read your messages and, where allowed, appeal a decision.",
      screen: "none",
    };
  if (i.openInfoRequests > 0)
    return {
      title: "Send the information we asked for",
      detail: `${i.openInfoRequests} request${i.openInfoRequests === 1 ? " is" : "s are"} waiting for your reply.`,
      screen: "info",
    };
  if (i.needsReplacementDocs > 0)
    return {
      title: "Replace a document",
      detail: "One or more documents could not be accepted. Upload clearer copies.",
      screen: "documents",
    };
  if (i.missingRequiredDocs > 0)
    return {
      title: "Upload your missing documents",
      detail: `${i.missingRequiredDocs} required document${i.missingRequiredDocs === 1 ? " is" : "s are"} still missing.`,
      screen: "documents",
    };
  if (i.offerStatus === "issued") {
    const left = i.offerExpiresAt
      ? Math.ceil((i.offerExpiresAt.getTime() - i.now.getTime()) / 86_400_000)
      : null;
    return {
      title: "Reply to your offer",
      detail:
        left !== null && left >= 0
          ? `Your offer expires in ${left} day${left === 1 ? "" : "s"}.`
          : "Accept or decline your offer of admission.",
      screen: "offer",
    };
  }
  if (i.openAppeal)
    return {
      title: "Your appeal is being reviewed",
      detail: "We will message you when it is decided.",
      screen: "appeal",
    };
  if (i.status === "REJECTED" || i.status === "WAITLISTED")
    return {
      title: "Read your decision",
      detail: "See the decision and whether you can appeal.",
      screen: "decision",
    };
  if (i.status === "ADMITTED")
    return {
      title: "Your admission is confirmed",
      detail: "An offer letter will appear here once issued.",
      screen: "decision",
    };
  return {
    title: "Nothing to do right now",
    detail: "Admissions is reviewing your application. We will message you.",
    screen: "none",
  };
}
