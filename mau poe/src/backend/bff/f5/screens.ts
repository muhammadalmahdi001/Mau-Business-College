import type { NavEntry, Persona } from "../personas";

/* ------------------------------------------------------------------------------------------------
 * The task screens of batch F5. Each screen has groups (the tabs on the page) and is offered to the roles whose
 * features it holds. Navigation gets one hub entry per role ("More tasks") plus a direct entry for the screen that
 * role uses most; the rest are reached from the hub.
 * ---------------------------------------------------------------------------------------------- */

export interface GroupDef {
  id: string;
  title: string;
  blurb: string;
}
export interface ScreenDef {
  id: string;
  title: string;
  purpose: string;
  icon: string;
  groups: GroupDef[];
}

export const SCREENS: ScreenDef[] = [
  {
    id: "assess",
    title: "Review workbench",
    icon: "clipboard-check",
    purpose:
      "Review evidence, judge criteria, ask learners for more, and record what you recommend.",
    groups: [
      {
        id: "evidence",
        title: "Evidence review",
        blurb: "Go through evidence item by item, unit by unit or criterion by criterion.",
      },
      {
        id: "outcomes",
        title: "Accept, return, reject",
        blurb: "Decide what happens to each piece of evidence, with reasons the learner can read.",
      },
      {
        id: "requests",
        title: "Ask the learner",
        blurb: "Request more evidence, a demonstration, or an answer to a question.",
      },
      {
        id: "records",
        title: "Interviews and declarations",
        blurb: "Keep your own records: annotations, interviews, declarations and conflicts.",
      },
      {
        id: "recommend",
        title: "Recommendations",
        blurb: "Recommend outcomes. A recommendation is not the final decision.",
      },
      {
        id: "submission",
        title: "Submissions",
        blurb: "Freeze, return in part, compare versions and give a final readiness view.",
      },
      {
        id: "feedback",
        title: "Feedback",
        blurb: "Feedback to learners and comments on their reflections.",
      },
    ],
  },
  {
    id: "assign",
    title: "Assignment and workload",
    icon: "users",
    purpose:
      "Give portfolios to qualified assessors, balance workload, and reassign when there is a conflict.",
    groups: [
      { id: "assign", title: "Assign", blurb: "Choose assessors and check they are authorised." },
      { id: "load", title: "Workload", blurb: "See who is overloaded and what could move." },
      {
        id: "handover",
        title: "Handover and conflicts",
        blurb: "Hand work over safely and reassign when someone has a conflict.",
      },
      {
        id: "deadlines",
        title: "Deadlines",
        blurb: "Track overdue submissions, extend deadlines and record exceptions.",
      },
      {
        id: "queues",
        title: "Queues",
        blurb: "Queue and reviewer allocation for submitted portfolios.",
      },
    ],
  },
  {
    id: "plan",
    title: "Assessment planning",
    icon: "document-check",
    purpose: "Plan how each unit is assessed, prepare tools, and keep tool versions under control.",
    groups: [
      {
        id: "plans",
        title: "Plans",
        blurb: "Create plans for units and tie them to curriculum versions.",
      },
      {
        id: "context",
        title: "Context and instructions",
        blurb: "Conditions, resources and instructions for learners and assessors.",
      },
      {
        id: "methods",
        title: "Methods",
        blurb: "Observation, questioning, written, practical, project and other methods.",
      },
      {
        id: "tools",
        title: "Tool control",
        blurb: "Version, approve, validate and retire assessment tools.",
      },
      {
        id: "matrices",
        title: "Matrices and checklists",
        blurb: "Evidence and method matrices, weighting and checklists.",
      },
      {
        id: "records",
        title: "Records",
        blurb: "Observation, oral and product records, task feedback and scheduling.",
      },
      {
        id: "formative",
        title: "Formative and summative",
        blurb: "Keep practice assessment apart from decisions, and note adjustments.",
      },
    ],
  },
  {
    id: "capture",
    title: "Evidence capture",
    icon: "camera",
    purpose:
      "Capture and describe evidence: observations, scripts, simulation outputs, team work and more.",
    groups: [
      {
        id: "observed",
        title: "Observed and recorded",
        blurb: "Practical activities seen by a trainer, assessor or supervisor.",
      },
      {
        id: "scripts",
        title: "Scripts and checklists",
        blurb: "Written scripts, marked work and completed checklists.",
      },
      {
        id: "lab",
        title: "Lab and live sessions",
        blurb: "Approved lab, simulation and live-session records.",
      },
      {
        id: "describe",
        title: "Describe the evidence",
        blurb: "Title, date, source, method, contribution and accessible descriptions.",
      },
      {
        id: "files",
        title: "Files and uploads",
        blurb: "Allowed types and sizes, resumable uploads and recoverable failures.",
      },
      {
        id: "organise",
        title: "Organise and find",
        blurb: "Group, search, annotate and download evidence.",
      },
    ],
  },
  {
    id: "tracking",
    title: "Continuous assessment",
    icon: "chart-bars",
    purpose:
      "Record assessment events over time and decide when a unit can be reviewed as complete.",
    groups: [
      {
        id: "events",
        title: "Events and attendance",
        blurb: "Assessment events, attendance and trainer observations.",
      },
      {
        id: "reassess",
        title: "Reassessment",
        blurb: "Reassessment opportunities and unit completion reviews.",
      },
      {
        id: "readiness",
        title: "Readiness and workplace",
        blurb: "Configurable readiness checks and workplace evidence tracking.",
      },
    ],
  },
  {
    id: "portfolios",
    title: "Portfolio administration",
    icon: "folder",
    purpose:
      "Create and control portfolios: identifiers, templates, states, history, transfers and closure.",
    groups: [
      {
        id: "create",
        title: "Create and link",
        blurb:
          "Create portfolios and link them to programmes, levels, units and curriculum versions.",
      },
      {
        id: "control",
        title: "States and history",
        blurb: "States, history, ownership, completeness and audit summaries.",
      },
      {
        id: "change",
        title: "Transfers and closure",
        blurb: "Cloning, transfers, closure and controlled reopening.",
      },
      {
        id: "folio",
        title: "Folio view",
        blurb: "References, ordering, previews, assembly versions and evidence indexes.",
      },
      {
        id: "identity",
        title: "Learner identity",
        blurb: "Student record links, identifiers, dates and candidate-number changes.",
      },
    ],
  },
  {
    id: "curriculum",
    title: "Curriculum and mapping",
    icon: "layers",
    purpose: "Maintain qualifications, units, criteria and the links between them, with history.",
    groups: [
      {
        id: "registry",
        title: "Registries",
        blurb: "Qualifications, programmes, units, outcomes and standards.",
      },
      {
        id: "standards",
        title: "Standards detail",
        blurb: "Elements, criteria, knowledge, skills, critical aspects and conditions.",
      },
      {
        id: "mapping",
        title: "Mapping",
        blurb: "Clusters, versions, thresholds and approved changes.",
      },
      {
        id: "imports",
        title: "Imports",
        blurb: "Validated imports of mappings from spreadsheets.",
      },
      {
        id: "sources",
        title: "Sources and requirements",
        blurb: "Official sources, editions and regulatory traceability.",
      },
    ],
  },
  {
    id: "decisions",
    title: "Decisions and results",
    icon: "document-check",
    purpose:
      "Record decisions, keep their history, correct them in a controlled way and reconcile with the gradebook.",
    groups: [
      {
        id: "record",
        title: "Record",
        blurb: "Outcomes, criterion and unit decisions with rationale and supporting evidence.",
      },
      {
        id: "review",
        title: "Review and correction",
        blurb: "Documented review, controlled correction and reassessment.",
      },
      {
        id: "gradebook",
        title: "Gradebook",
        blurb: "Contracts, reconciliation and authorised exports.",
      },
    ],
  },
  {
    id: "quality",
    title: "Evidence quality",
    icon: "shield",
    purpose:
      "Judge validity, sufficiency, currency and authenticity, and deal with concerns openly.",
    groups: [
      {
        id: "judge",
        title: "Judge the evidence",
        blurb: "Validity, sufficiency, currency and authenticity.",
      },
      {
        id: "authenticity",
        title: "Authenticity",
        blurb: "Identity, source checks, questioning and concerns.",
      },
      {
        id: "provenance",
        title: "Provenance and teamwork",
        blurb: "Where the evidence came from and who produced it.",
      },
      {
        id: "remedy",
        title: "Remedies",
        blurb: "Rejections, overrides, remediation, revalidation and expiry.",
      },
    ],
  },
  {
    id: "verification",
    title: "Verification and moderation",
    icon: "layers",
    purpose: "Plan sampling, review decisions for consistency and run moderation.",
    groups: [
      {
        id: "setup",
        title: "Verifiers and plans",
        blurb: "Assign verifiers, set plans and strategies.",
      },
      { id: "sampling", title: "Sampling", blurb: "Select evidence across assessors and units." },
      {
        id: "moderation",
        title: "Moderation",
        blurb: "Meetings, minutes, disagreements and declarations.",
      },
      { id: "follow", title: "Follow-up", blurb: "Outcomes, independent review and escalation." },
    ],
  },
  {
    id: "appeals",
    title: "Appeals support",
    icon: "flag",
    purpose: "Support a learner’s appeal from supporting documents through to the outcome notice.",
    groups: [
      {
        id: "learner",
        title: "For learners",
        blurb: "Add documents, escalate and raise a complaint.",
      },
      {
        id: "handling",
        title: "Handling",
        blurb: "Acknowledge, assign, investigate and record the outcome.",
      },
    ],
  },
  {
    id: "workplace",
    title: "Workplace learning",
    icon: "briefcase",
    purpose: "Placements, supervisors, work records, visits and sign-offs.",
    groups: [
      {
        id: "learner",
        title: "Learner records",
        blurb: "Placement links, supervisor details and work records.",
      },
      {
        id: "supervisor",
        title: "Supervisor",
        blurb: "Feedback, confirmation, redaction and discrepancies.",
      },
      {
        id: "assessor",
        title: "Assessor and trainer",
        blurb: "Visits, reports, confidential evidence and sign-offs.",
      },
    ],
  },
  {
    id: "rpl",
    title: "Recognition of prior learning",
    icon: "award",
    purpose: "Declare prior learning, gather evidence, assess it and record the decision.",
    groups: [
      {
        id: "candidate",
        title: "Candidate",
        blurb: "Pathway, declaration, prior evidence and mapping.",
      },
      {
        id: "assess",
        title: "Assessment",
        blurb: "Interviews, challenge tests, verification and recommendations.",
      },
      {
        id: "decide",
        title: "Decision",
        blurb: "Authorised decisions and supplementary assessment.",
      },
    ],
  },
  {
    id: "vbl",
    title: "Virtual Business Lab link",
    icon: "link",
    purpose: "Bring lab activities in as evidence and tie them to the criteria they prove.",
    groups: [
      {
        id: "connect",
        title: "Connect",
        blurb: "Interfaces, imports, exports and source identifiers.",
      },
      {
        id: "link",
        title: "Link to criteria",
        blurb: "Documents, accounts, meetings, presentations and role-plays.",
      },
      {
        id: "competence",
        title: "Demonstrated competence",
        blurb: "Where an assessor must see competence for themselves.",
      },
    ],
  },
  {
    id: "cdacc",
    title: "CDACC assessment support",
    icon: "document-check",
    purpose:
      "Set up the awarding body, prepare for assessment, record written, oral and practical assessments, and report to CDACC.",
    groups: [
      {
        id: "setup",
        title: "Set up",
        blurb: "Body profile, standards, outcome words and assessment references.",
      },
      {
        id: "prepare",
        title: "Prepare",
        blurb: "Coverage, readiness, documents and gap actions before assessment.",
      },
      {
        id: "record",
        title: "Record assessments",
        blurb: "Written papers, oral sessions, timetables, scripts and assessor reports.",
      },
      {
        id: "report",
        title: "Report and submit",
        blurb: "Indexes, summaries, evidence packs and submission references.",
      },
    ],
  },
  {
    id: "nita",
    title: "NITA trade testing",
    icon: "layers",
    purpose:
      "Set up NITA standards, run the testing centre, check candidates, record practical tests and handle results and certificates.",
    groups: [
      {
        id: "setup",
        title: "NITA set-up",
        blurb: "Body profile, standards, curricula, guidelines and wording checks.",
      },
      {
        id: "centre",
        title: "Testing centre",
        blurb: "Bookings, series, examiners, supervisors, readiness, equipment and inspections.",
      },
      {
        id: "candidate",
        title: "Candidates",
        blurb: "Trade and grade, documents, eligibility and practical evidence templates.",
      },
      {
        id: "assess",
        title: "Practical test",
        blurb:
          "Task instructions, measurements, checklists, safety, timings and examiner observations.",
      },
      {
        id: "results",
        title: "Results and certificates",
        blurb: "Submitting, reconciling, status, certificate references and replacements.",
      },
    ],
  },
  {
    id: "reports",
    title: "Reports and dashboards",
    icon: "chart-bars",
    purpose:
      "See where portfolios stand, what is waiting, and how results break down, and download or record a report.",
    groups: [
      {
        id: "dashboards",
        title: "Dashboards",
        blurb: "Progress, waiting submissions and institution overview.",
      },
      {
        id: "breakdowns",
        title: "Breakdowns",
        blurb: "Results, evidence sources, curriculum versions and remediation.",
      },
      {
        id: "exports",
        title: "Downloads and report records",
        blurb: "Spreadsheets, date ranges, what a person may see and the report log.",
      },
    ],
  },
  {
    id: "settings",
    title: "Configuration and security",
    icon: "sliders",
    purpose:
      "Check the college’s rules, file policies, standards and security settings before anything depends on them.",
    groups: [
      {
        id: "rules",
        title: "Rules and workflows",
        blurb: "Workflows, deadlines, sampling and the change history.",
      },
      {
        id: "files",
        title: "Files and retention",
        blurb: "Evidence types, file limits and how long records are kept.",
      },
      {
        id: "standards",
        title: "Standards and checklists",
        blurb: "Outcome words and quality checklists.",
      },
      {
        id: "security",
        title: "Security and privacy",
        blurb: "Permissions, sharing, consent and unusual activity.",
      },
    ],
  },
  {
    id: "operations",
    title: "Operations and storage",
    icon: "tools",
    purpose:
      "Keep the system healthy: backups, storage, accessibility, service outages and capacity claims.",
    groups: [
      {
        id: "storage",
        title: "Storage and backup",
        blurb: "Backups, restore tests, compression, archiving and orphaned files.",
      },
      {
        id: "health",
        title: "System health",
        blurb: "Uploads, outages, rate limits, logs, capacity claims and start-up checks.",
      },
      {
        id: "access",
        title: "Accessibility",
        blurb: "Error messages, accommodations and equivalent adjusted assessments.",
      },
    ],
  },
  {
    id: "records",
    title: "Records and compliance",
    icon: "shield",
    purpose:
      "Exports, retention, data requests, reconciliation, accessibility and notification settings.",
    groups: [
      {
        id: "exports",
        title: "Exports",
        blurb: "Portfolio packages with manifest, mappings, records and hashes.",
      },
      {
        id: "data",
        title: "Data protection",
        blurb: "Retention, deletion, legal hold, access requests and incidents.",
      },
      {
        id: "connect",
        title: "Imports and reconciliation",
        blurb: "Validated imports and mismatch reports.",
      },
      {
        id: "access",
        title: "Accessibility and support",
        blurb: "Approved accommodations, alternative formats and translation.",
      },
      { id: "notify", title: "Notifications", blurb: "Your notification preferences." },
    ],
  },
];

export const SCREEN_BY_ID = new Map(SCREENS.map((s) => [s.id, s]));

/** One hub entry per role, plus the screen each role works in most. Labels are looked up as `nav5.*` strings. */
export const NAV_F5: Partial<Record<Persona, NavEntry[]>> = {
  learner: [
    {
      id: "tasks",
      route: "/work",
      icon: "list",
      labelKey: "nav5.tasks",
      since: "F5",
      after: "workplace",
    },
  ],
  assessor: [
    {
      id: "workbench",
      route: "/work/assess",
      icon: "clipboard-check",
      labelKey: "nav5.assess",
      since: "F5",
      after: "queue",
    },
    {
      id: "tasks",
      route: "/work",
      icon: "list",
      labelKey: "nav5.tasks",
      since: "F5",
      after: "my_learners",
    },
  ],
  trainer: [
    {
      id: "plan",
      route: "/work/plan",
      icon: "document-check",
      labelKey: "nav5.plan",
      since: "F5",
      after: "learners",
    },
    {
      id: "tasks",
      route: "/work",
      icon: "list",
      labelKey: "nav5.tasks",
      since: "F5",
      after: "cohort",
    },
  ],
  verifier: [
    {
      id: "verification",
      route: "/work/verification",
      icon: "layers",
      labelKey: "nav5.verification",
      since: "F5",
      after: "overview",
    },
    {
      id: "tasks",
      route: "/work",
      icon: "list",
      labelKey: "nav5.tasks",
      since: "F5",
      after: "consistency",
    },
  ],
  coordinator: [
    {
      id: "assign",
      route: "/work/assign",
      icon: "users",
      labelKey: "nav5.assign",
      since: "F5",
      after: "assessors",
    },
    { id: "tasks", route: "/work", icon: "list", labelKey: "nav5.tasks", since: "F5" },
  ],
  admin: [
    {
      id: "records",
      route: "/work/records",
      icon: "shield",
      labelKey: "nav5.records",
      since: "F5",
      after: "health",
    },
    { id: "tasks", route: "/work", icon: "list", labelKey: "nav5.tasks", since: "F5" },
  ],
};
