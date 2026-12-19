// B8 DPR-041: prepares the notice the ODPC must receive within 72 hours of a breach (Data Protection Act 2019, s.43).
// Pure function: it only arranges what the assessment already holds and says what is still missing; a person reads, completes and sends it.
import type { Factors } from "./b4-dpr-rules.js";

export type OdpcInput = {
  code: string;
  title: string;
  summary: string;
  discoveredAt: Date;
  containedAt: Date | null;
  dataCategories: string[];
  subjectGroups: { group: string; count: number }[];
  totalSubjects: number;
  factors: Factors;
  score: number;
  recommendation: string;
  decision: string;
  decisionRationale: string | null;
  odpcDeadline: Date;
  odpcNotifiedAt: Date | null;
  subjectsNotifiedAt: Date | null;
};
export type OdpcOrg = {
  name: string;
  registrationNo?: string;
  dpoName?: string;
  dpoEmail?: string;
  dpoPhone?: string;
};
export type OdpcNotice = {
  subject: string;
  text: string;
  sections: { heading: string; body: string }[];
  missing: string[];
  late: boolean;
  hoursLate: number;
};

const HARM: Record<string, string> = {
  identity: "impersonation or identity fraud",
  financial: "financial loss or fraud",
  health: "distress, stigma or discrimination",
  children: "harm to children, who need extra protection",
  contact: "unwanted contact, phishing and scams",
  academic: "unfair treatment or damage to academic standing",
  disciplinary: "reputational harm",
  biometric: "permanent loss of a biometric identifier",
  religion: "discrimination",
  ethnicity: "discrimination",
};
const label = (c: string) => c.replace(/_/g, " ");
const when = (d: Date) => d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
const list = (xs: string[]) =>
  xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];

export function buildOdpcNotice(a: OdpcInput, org: OdpcOrg, now: Date = new Date()): OdpcNotice {
  const missing: string[] = [];
  const sentAt = a.odpcNotifiedAt ?? now;
  const hoursLate = Math.max(
    0,
    Math.round(((sentAt.getTime() - a.odpcDeadline.getTime()) / 3_600_000) * 10) / 10,
  );
  const late = hoursLate > 0;
  if (!org.dpoEmail && !org.dpoPhone)
    missing.push("Contact details of the Data Protection Officer (set DPO_EMAIL or DPO_PHONE).");
  if (!org.dpoName) missing.push("Name of the Data Protection Officer (set DPO_NAME).");
  if (!a.containedAt)
    missing.push("Say whether the breach is contained and when (no containment time is recorded).");
  if (a.decision === "pending")
    missing.push("The Principal's decision on notifying the people affected is still pending.");
  if (late)
    missing.push(
      `The notice is ${hoursLate} hours past the 72-hour deadline: add the reasons for the delay.`,
    );
  if (!a.factors.mitigated)
    missing.push("No mitigating measures are recorded; list what has been done to reduce harm.");
  const harms = [...new Set(a.dataCategories.map((c) => HARM[c]).filter(Boolean))];
  const f = a.factors;
  const measures = [
    a.containedAt
      ? `The breach was contained on ${when(a.containedAt)}.`
      : "Containment is still in progress.",
    f.encrypted ? "The affected data was encrypted." : "The affected data was not encrypted.",
    f.mitigated ? "Steps have been taken to reduce the harm to the people affected." : null,
    a.decision === "notify_subjects"
      ? a.subjectsNotifiedAt
        ? `The people affected were told on ${when(a.subjectsNotifiedAt)}.`
        : "The people affected will be told directly."
      : a.decision === "notify_odpc_only"
        ? "The risk to the people affected was assessed as not high enough to require telling them individually."
        : null,
  ].filter(Boolean) as string[];
  const sections = [
    {
      heading: "1. Who is reporting",
      body: `${org.name}${org.registrationNo ? ` (ODPC registration ${org.registrationNo})` : ""}.\nData Protection Officer: ${org.dpoName ?? "[name needed]"}, ${[org.dpoEmail, org.dpoPhone].filter(Boolean).join(", ") || "[contact details needed]"}.\nInternal reference: ${a.code}.`,
    },
    { heading: "2. What happened", body: `${a.title}.\n${a.summary}` },
    {
      heading: "3. When",
      body: `Discovered: ${when(a.discoveredAt)}.\n${a.containedAt ? `Contained: ${when(a.containedAt)}.` : "Not yet contained."}\n72-hour deadline: ${when(a.odpcDeadline)}. Reported: ${when(sentAt)}${late ? ` (${hoursLate} hours late)` : " (within the deadline)"}.`,
    },
    {
      heading: "4. Data and people affected",
      body: `Kinds of personal data: ${list(a.dataCategories.map(label)) || "[not recorded]"}.\nPeople affected: about ${a.totalSubjects.toLocaleString("en-US")}${a.subjectGroups.length ? ` (${a.subjectGroups.map((g) => `${g.group}: ${g.count.toLocaleString("en-US")}`).join("; ")})` : ""}.\nHow it happened: ${[f.exfiltrated ? "data left our control" : "no sign the data left our control", f.publiclyExposed ? "it was publicly exposed" : null, f.malicious ? "the cause was malicious" : "the cause was not malicious"].filter(Boolean).join("; ")}.`,
    },
    {
      heading: "5. Likely consequences for the people affected",
      body: harms.length
        ? `Possible harm: ${list(harms)}. Our assessed risk score is ${a.score}.`
        : `No specific harm identified from the categories recorded. Our assessed risk score is ${a.score}.`,
    },
    { heading: "6. What we have done and will do", body: measures.join("\n") },
  ];
  const text =
    `NOTIFICATION OF A PERSONAL DATA BREACH TO THE OFFICE OF THE DATA PROTECTION COMMISSIONER\n\n` +
    sections.map((s) => `${s.heading}\n${s.body}`).join("\n\n") +
    (late ? "\n\n7. Reasons for the delay\n[to be completed]" : "") +
    "\n";
  return {
    subject: `Personal data breach notification: ${a.title} (${a.code})`,
    text,
    sections,
    missing,
    late,
    hoursLate,
  };
}
