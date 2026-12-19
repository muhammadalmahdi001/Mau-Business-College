// B9 STD-016/032/033/034, ALU-002/003, CAR-001/008 — the catalogue of requests people may make and the rules for moving them along.
export type FieldDef = {
  key: string;
  label: string;
  type: "text" | "longtext" | "number" | "choice" | "email";
  required: boolean;
  choices?: { id: string; label: string }[];
  min?: number;
  max?: number;
};
export type KindDef = {
  id: string;
  label: string;
  blurb: string;
  audience: string[];
  handlers: string[];
  fields: FieldDef[];
  subject: (d: Record<string, unknown>) => string;
};

const OFFICE = ["REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
const CAREER = ["CAREER_OFFICER", "COUNSELLOR", "PRINCIPAL", "SUPER_ADMIN"];
const FIN = ["FINANCE_OFFICER", "ACCOUNTANT", "PRINCIPAL", "SUPER_ADMIN"];

export const KINDS: KindDef[] = [
  {
    id: "installment_plan",
    label: "Fee instalment plan",
    blurb: "Ask to pay the balance of your fees in instalments.",
    audience: ["STUDENT"],
    handlers: FIN,
    fields: [
      {
        key: "amount",
        label: "Balance you want to spread (KES)",
        type: "number",
        required: true,
        min: 1000,
        max: 5000000,
      },
      {
        key: "instalments",
        label: "Number of instalments",
        type: "number",
        required: true,
        min: 2,
        max: 6,
      },
      { key: "reason", label: "Why do you need instalments?", type: "longtext", required: true },
    ],
    subject: (d) =>
      `Instalment plan for KES ${Number(d.amount ?? 0).toLocaleString("en-KE")} in ${d.instalments} parts`,
  },
  {
    id: "document_request",
    label: "Document request",
    blurb: "Ask for a transcript, certificate copy, fee statement or letter.",
    audience: ["STUDENT", "ALUMNUS"],
    handlers: OFFICE,
    fields: [
      {
        key: "document",
        label: "Which document?",
        type: "choice",
        required: true,
        choices: [
          { id: "transcript", label: "Academic transcript" },
          { id: "certificate_copy", label: "Certified copy of certificate" },
          { id: "fee_statement", label: "Fee statement" },
          { id: "letter", label: "Letter (proof of study or completion)" },
          { id: "other", label: "Something else" },
        ],
      },
      { key: "copies", label: "Copies", type: "number", required: true, min: 1, max: 5 },
      {
        key: "delivery",
        label: "How will you receive it?",
        type: "choice",
        required: true,
        choices: [
          { id: "collect", label: "I will collect it" },
          { id: "email", label: "Send by e-mail" },
        ],
      },
      { key: "note", label: "Anything we should know?", type: "longtext", required: false },
    ],
    subject: (d) =>
      `Document request: ${String(d.document ?? "").replace(/_/g, " ")} (${d.copies})`,
  },
  {
    id: "service_application",
    label: "Application for a college service",
    blurb: "Apply for a bursary, accommodation, an ID card replacement or other support.",
    audience: ["STUDENT"],
    handlers: [...OFFICE, "COUNSELLOR", "FINANCE_OFFICER"],
    fields: [
      {
        key: "service",
        label: "Which service?",
        type: "choice",
        required: true,
        choices: [
          { id: "bursary", label: "Bursary or fee support" },
          { id: "accommodation", label: "Accommodation" },
          { id: "id_card", label: "Student ID card replacement" },
          { id: "counselling", label: "Counselling support" },
          { id: "special_needs", label: "Learning support" },
        ],
      },
      { key: "reason", label: "Tell us why you are applying", type: "longtext", required: true },
    ],
    subject: (d) => `Service application: ${String(d.service ?? "").replace(/_/g, " ")}`,
  },
  {
    id: "qualification_verification",
    label: "Qualification verification",
    blurb: "Ask the college to confirm your qualification to an employer or institution.",
    audience: ["ALUMNUS"],
    handlers: OFFICE,
    fields: [
      { key: "qualification", label: "Qualification", type: "text", required: true },
      {
        key: "yearCompleted",
        label: "Year completed",
        type: "number",
        required: true,
        min: 1990,
        max: 2100,
      },
      { key: "verifierName", label: "Who should we confirm it to?", type: "text", required: true },
      { key: "verifierEmail", label: "Their e-mail address", type: "email", required: true },
    ],
    subject: (d) => `Verify ${d.qualification} (${d.yearCompleted}) for ${d.verifierName}`,
  },
  {
    id: "career_guidance",
    label: "Career guidance referral",
    blurb: "Ask to see a career adviser.",
    audience: ["STUDENT", "ALUMNUS"],
    handlers: CAREER,
    fields: [
      {
        key: "topic",
        label: "What would you like help with?",
        type: "choice",
        required: true,
        choices: [
          { id: "choosing_path", label: "Choosing a career path" },
          { id: "job_search", label: "Job search" },
          { id: "further_study", label: "Further study" },
          { id: "self_employment", label: "Starting a business" },
        ],
      },
      {
        key: "mode",
        label: "Preferred way to meet",
        type: "choice",
        required: true,
        choices: [
          { id: "in_person", label: "In person" },
          { id: "online", label: "Online" },
        ],
      },
      { key: "note", label: "Anything else?", type: "longtext", required: false },
    ],
    subject: (d) => `Career guidance: ${String(d.topic ?? "").replace(/_/g, " ")}`,
  },
  {
    id: "cv_interview_service",
    label: "CV or interview service",
    blurb: "Ask for a CV review or a mock interview with the careers office.",
    audience: ["STUDENT", "ALUMNUS"],
    handlers: CAREER,
    fields: [
      {
        key: "service",
        label: "Which service?",
        type: "choice",
        required: true,
        choices: [
          { id: "cv_review", label: "CV review" },
          { id: "mock_interview", label: "Mock interview" },
          { id: "both", label: "Both" },
        ],
      },
      {
        key: "targetRole",
        label: "What kind of job are you aiming for?",
        type: "text",
        required: true,
      },
    ],
    subject: (d) => `${String(d.service ?? "").replace(/_/g, " ")} for ${d.targetRole}`,
  },
];

export const kindById = (id: string) => KINDS.find((k) => k.id === id) ?? null;
export const kindsFor = (role: string) => KINDS.filter((k) => k.audience.includes(role));
export const handlerKinds = (role: string) => KINDS.filter((k) => k.handlers.includes(role));
export const STATUS_TEXT: Record<string, string> = {
  open: "Received",
  in_progress: "Being handled",
  needs_info: "We need more from you",
  approved: "Approved",
  rejected: "Not approved",
  completed: "Done",
  cancelled: "Cancelled",
};
export const OPEN_STATES = ["open", "in_progress", "needs_info", "approved"];

/** First problem found with the details, or "" when they are fine. */
export function detailsProblem(kind: KindDef, d: Record<string, unknown>): string {
  for (const f of kind.fields) {
    const v = d[f.key];
    const empty = v === undefined || v === null || String(v).trim() === "";
    if (empty) {
      if (f.required) return `${f.label} is required.`;
      continue;
    }
    if (f.type === "number") {
      const n = Number(v);
      if (!Number.isFinite(n) || !Number.isInteger(n)) return `${f.label} must be a whole number.`;
      if (f.min !== undefined && n < f.min) return `${f.label} must be at least ${f.min}.`;
      if (f.max !== undefined && n > f.max) return `${f.label} must be at most ${f.max}.`;
    } else if (f.type === "choice") {
      if (!f.choices?.some((c) => c.id === v)) return `Choose one of the options for "${f.label}".`;
    } else if (f.type === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v)))
        return `${f.label} must be a valid e-mail address.`;
    } else if (String(v).length > 1500) return `${f.label} is too long.`;
  }
  if (kind.id === "installment_plan" && Number(d.amount) / Number(d.instalments) < 500)
    return "Each instalment must be at least KES 500; choose fewer instalments.";
  return "";
}

/** What the requester may do, and what a handler may do, from each state. */
export const HANDLER_MOVES: Record<string, string[]> = {
  open: ["take", "ask", "decide"],
  in_progress: ["ask", "decide"],
  needs_info: [],
  approved: ["complete"],
  rejected: [],
  completed: [],
  cancelled: [],
};
export const REQUESTER_MOVES: Record<string, string[]> = {
  open: ["cancel"],
  in_progress: ["cancel"],
  needs_info: ["respond", "cancel"],
  approved: [],
  rejected: [],
  completed: [],
  cancelled: [],
};
export const refNo = (now = new Date()) =>
  `REQ-${now.getUTCFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
