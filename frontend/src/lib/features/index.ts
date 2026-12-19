// A48 — catalogue of the designed feature pages. Metadata is eager (for the hub); each spec loads on demand.
import { useEffect, useState } from "react";
import type { FeatureSpec, Portal } from "../feature-kit";
import { friendly } from "./friendly";

type Meta = {
  slug: string;
  title: string;
  blurb: string;
  portals: Portal[];
  load: () => Promise<{ default: FeatureSpec }>;
};
const ST: Portal[] = ["student", "trainer", "admin"];
const RAW_INDEX: Meta[] = [
  {
    slug: "onboarding-help",
    title: "Onboarding and help centre",
    blurb: "Checklists, tutorials, FAQs, videos, downloads and help authoring.",
    portals: ST,
    load: () => import("./onboarding-help"),
  },
  {
    slug: "library",
    title: "Library",
    blurb: "Reading shelf, reading lists, citations, catalogue health, licences and imports.",
    portals: ST,
    load: () => import("./library"),
  },
  {
    slug: "feedback",
    title: "Feedback and surveys",
    blurb: "Give feedback, answer surveys, design surveys, read results and act on them.",
    portals: ST,
    load: () => import("./feedback"),
  },
  {
    slug: "training",
    title: "Trainer workspace",
    blurb:
      "Classes, marking tools, grade changes, referrals, consultation hours and your reflection journal.",
    portals: ST,
    load: () => import("./training"),
  },
  {
    slug: "communications",
    title: "Communications",
    blurb: "Notification preferences, messages, scheduled sends, templates and delivery tracking.",
    portals: ST,
    load: () => import("./communications"),
  },
  {
    slug: "platform",
    title: "Platform settings",
    blurb: "Accessibility, language, time, campuses, maintenance, feature switches and backups.",
    portals: ST,
    load: () => import("./platform"),
  },
  {
    slug: "privacy",
    title: "Data privacy",
    blurb: "Your privacy choices and requests, and the data protection office tools.",
    portals: ST,
    load: () => import("./privacy"),
  },
  {
    slug: "files",
    title: "Files",
    blurb: "Search, organise, version, archive and recover files; storage limits and security.",
    portals: ST,
    load: () => import("./files"),
  },
  {
    slug: "backups",
    title: "Backups and continuity",
    blurb: "Backup jobs, recovery drills, targets, alerts and the continuity plan.",
    portals: ["admin"],
    load: () => import("./backups"),
  },
  {
    slug: "governance",
    title: "Data governance",
    blurb: "Data owners, quality rules, lineage, holds, disposal, exports and sharing approvals.",
    portals: ST,
    load: () => import("./governance"),
  },
  // A49-GEN-START (written by scripts/gen-a49-specs.py)
  {
    slug: "access-ops",
    title: "ACL: C: Roles, Permissions, and Access Control",
    blurb:
      "Screens for the acl: c: roles, permissions, and access control features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./access-ops"),
  },
  {
    slug: "admin-overview",
    title: "ADM: AO: LMS Administration",
    blurb:
      "Screens for the adm: ao: lms administration features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./admin-overview"),
  },
  {
    slug: "knowledge-base",
    title: "AI: Y: AI-Powered Learning",
    blurb:
      "Screens for the ai: y: ai-powered learning features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./knowledge-base"),
  },
  {
    slug: "ana41",
    title: "ANA: AA: Learning Analytics and Early Intervention",
    blurb:
      "Screens for the ana: aa: learning analytics and early intervention features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./ana41"),
  },
  {
    slug: "ana42",
    title: "ANA: AA: Learning Analytics and Early Intervention",
    blurb:
      "Screens for the ana: aa: learning analytics and early intervention features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./ana42"),
  },
  {
    slug: "analytics-compare",
    title: "ANA: AA: Learning Analytics and Early Intervention",
    blurb:
      "Screens for the ana: aa: learning analytics and early intervention features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./analytics-compare"),
  },
  {
    slug: "apl40",
    title: "APL: AU: Student Feedback and Appeals",
    blurb:
      "Screens for the apl: au: student feedback and appeals features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./apl40"),
  },
  {
    slug: "attendance-ops",
    title: "ATT: U: Attendance and Participation",
    blurb:
      "Screens for the att: u: attendance and participation features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./attendance-ops"),
  },
  {
    slug: "attendance",
    title: "ATT: U: Attendance and Participation",
    blurb:
      "Screens for the att: u: attendance and participation features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./attendance"),
  },
  {
    slug: "access-control",
    title: "Access control",
    blurb: "Permissions, approvals and audit of who may do what.",
    portals: ["admin"],
    load: () => import("./access-control"),
  },
  {
    slug: "accounts-access",
    title: "Accounts and access",
    blurb: "Sign-in, roles, sessions and access rules.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./accounts-access"),
  },
  {
    slug: "accreditation",
    title: "Accreditation",
    blurb: "Accreditation evidence and reviews.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./accreditation"),
  },
  {
    slug: "administration",
    title: "Administration",
    blurb: "Course and programme administration tools.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./administration"),
  },
  {
    slug: "ai",
    title: "Ai",
    blurb:
      "Screens for the ai features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./ai"),
  },
  {
    slug: "applications",
    title: "Applications",
    blurb:
      "Screens for the applications features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./applications"),
  },
  {
    slug: "assignments-hub",
    title: "Assignments",
    blurb: "Set, submit, mark and track assignments.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./assignments-hub"),
  },
  {
    slug: "gamification",
    title: "Badges and rewards",
    blurb: "Badges, points, streaks and leaderboards.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./gamification"),
  },
  {
    slug: "cal40",
    title: "CAL: AC: Calendar, Scheduling, and Deadlines",
    blurb:
      "Screens for the cal: ac: calendar, scheduling, and deadlines features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./cal40"),
  },
  {
    slug: "certificates",
    title: "CER: AD: Certificates, Badges, and Achievements",
    blurb:
      "Screens for the cer: ad: certificates, badges, and achievements features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./certificates"),
  },
  {
    slug: "certificate-ops",
    title: "CER: AD: Certificates, Badges, and Achievements",
    blurb:
      "Screens for the cer: ad: certificates, badges, and achievements features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./certificate-ops"),
  },
  {
    slug: "credentials",
    title: "CER: AD: Certificates, Badges, and Achievements",
    blurb:
      "Screens for the cer: ad: certificates, badges, and achievements features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./credentials"),
  },
  {
    slug: "competency",
    title: "CMP: F: Curriculum, Competency, and Outcome Management",
    blurb:
      "Screens for the cmp: f: curriculum, competency, and outcome management features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./competency"),
  },
  {
    slug: "rpl",
    title: "CMP: F: Curriculum, Competency, and Outcome Management",
    blurb:
      "Screens for the cmp: f: curriculum, competency, and outcome management features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./rpl"),
  },
  {
    slug: "peer-review",
    title: "COL: V: Discussion Forums and Collaboration",
    blurb:
      "Screens for the col: v: discussion forums and collaboration features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./peer-review"),
  },
  {
    slug: "col44",
    title: "COL: V: Discussion Forums and Collaboration",
    blurb:
      "Screens for the col: v: discussion forums and collaboration features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./col44"),
  },
  {
    slug: "lms-extras",
    title: "COM: W: Communication and Notifications",
    blurb:
      "Screens for the com: w: communication and notifications features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./lms-extras"),
  },
  {
    slug: "registry",
    title: "CRS: E: Course and Programme Management",
    blurb:
      "Screens for the crs: e: course and programme management features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./registry"),
  },
  {
    slug: "career",
    title: "Career",
    blurb:
      "Screens for the career features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./career"),
  },
  {
    slug: "competency-assessment",
    title: "Competency-based assessment",
    blurb: "Competency units, evidence and sign-off.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./competency-assessment"),
  },
  {
    slug: "compliance-checks",
    title: "Compliance",
    blurb: "Regulator requirements, evidence and reviews.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./compliance-checks"),
  },
  {
    slug: "compliance",
    title: "Compliance",
    blurb:
      "Screens for the compliance features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./compliance"),
  },
  {
    slug: "course-lifecycle",
    title: "Course lifecycle",
    blurb:
      "Screens for the course lifecycle features: every action the backend offers, with the fields it expects.",
    portals: ["trainer"],
    load: () => import("./course-lifecycle"),
  },
  {
    slug: "dash40",
    title: "DASH: D: User Profiles and Dashboards",
    blurb:
      "Screens for the dash: d: user profiles and dashboards features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./dash40"),
  },
  {
    slug: "dex",
    title: "DATA: AI: Data Import, Export, and Migration",
    blurb:
      "Screens for the data: ai: data import, export, and migration features: every action the backend offers, with the fields it expects.",
    portals: ["student", "admin"],
    load: () => import("./dex"),
  },
  {
    slug: "data37",
    title: "DATA: AI: Data Import, Export, and Migration",
    blurb:
      "Screens for the data: ai: data import, export, and migration features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./data37"),
  },
  {
    slug: "dev44",
    title: "DEV: AY: Developer, API, and Technical Operations",
    blurb:
      "Screens for the dev: ay: developer, api, and technical operations features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./dev44"),
  },
  {
    slug: "developer-docs",
    title: "Developer docs",
    blurb:
      "Screens for the developer docs features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./developer-docs"),
  },
  {
    slug: "enrolment-ops",
    title: "ENR: J: Student Enrolment and Learning Access",
    blurb:
      "Screens for the enr: j: student enrolment and learning access features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./enrolment-ops"),
  },
  {
    slug: "content",
    title: "ENR: J: Student Enrolment and Learning Access",
    blurb:
      "Screens for the enr: j: student enrolment and learning access features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./content"),
  },
  {
    slug: "exam-ops",
    title: "EXM: O: Examinations and Summative Assessment",
    blurb:
      "Screens for the exm: o: examinations and summative assessment features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./exam-ops"),
  },
  {
    slug: "exams",
    title: "EXM: O: Examinations and Summative Assessment",
    blurb:
      "Screens for the exm: o: examinations and summative assessment features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./exams"),
  },
  {
    slug: "exam-ops-mops",
    title: "EXM: O: Examinations and Summative Assessment",
    blurb:
      "Screens for the exm: o: examinations and summative assessment features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./exam-ops-mops"),
  },
  {
    slug: "employers",
    title: "Employers",
    blurb:
      "Screens for the employers features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./employers"),
  },
  {
    slug: "exams-hub",
    title: "Exams",
    blurb: "Exam setup, sittings, marking and results.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./exams-hub"),
  },
  {
    slug: "external-examiners",
    title: "External examiners and moderation",
    blurb: "Moderation, external review and sign-off.",
    portals: ["admin"],
    load: () => import("./external-examiners"),
  },
  {
    slug: "fdb",
    title: "FDB: AE: Feedback, Evaluation, and Quality Improvement",
    blurb:
      "Screens for the fdb: ae: feedback, evaluation, and quality improvement features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./fdb"),
  },
  {
    slug: "feedback",
    title: "Feedback",
    blurb:
      "Screens for the feedback features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./feedback"),
  },
  {
    slug: "file-controls",
    title: "File controls",
    blurb: "Upload rules, scanning and retention for files.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./file-controls"),
  },
  {
    slug: "gov38",
    title: "GOV: BD: Data Governance and Record Lifecycle",
    blurb:
      "Screens for the gov: bd: data governance and record lifecycle features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./gov38"),
  },
  {
    slug: "grade-ops",
    title: "GRD: Q: Grading, Gradebook, and Results",
    blurb:
      "Screens for the grd: q: grading, gradebook, and results features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./grade-ops"),
  },
  {
    slug: "governance",
    title: "Governance",
    blurb:
      "Screens for the governance features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./governance"),
  },
  {
    slug: "integration-vbl",
    title: "INTG: AH: Integration and Interoperability",
    blurb:
      "Screens for the intg: ah: integration and interoperability features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./integration-vbl"),
  },
  {
    slug: "xapi",
    title: "INTG: AH: Integration and Interoperability",
    blurb:
      "Screens for the intg: ah: integration and interoperability features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./xapi"),
  },
  {
    slug: "kuccps",
    title: "Kuccps",
    blurb:
      "Screens for the kuccps features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./kuccps"),
  },
  {
    slug: "live-ops",
    title: "LIVE: T: Live Classes and Virtual Classrooms",
    blurb:
      "Screens for the live: t: live classes and virtual classrooms features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./live-ops"),
  },
  {
    slug: "live43",
    title: "LIVE: T: Live Classes and Virtual Classrooms",
    blurb:
      "Screens for the live: t: live classes and virtual classrooms features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./live43"),
  },
  {
    slug: "media",
    title: "LMS Core Architecture and Platform Foundation",
    blurb:
      "Screens for the lms core architecture and platform foundation features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./media"),
  },
  {
    slug: "mob43",
    title: "MOB: AG: Mobile Learning and Offline Support",
    blurb:
      "Screens for the mob: ag: mobile learning and offline support features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./mob43"),
  },
  {
    slug: "mob44",
    title: "MOB: AG: Mobile Learning and Offline Support",
    blurb:
      "Screens for the mob: ag: mobile learning and offline support features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./mob44"),
  },
  {
    slug: "me",
    title: "Me",
    blurb:
      "Screens for the me features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./me"),
  },
  {
    slug: "ops",
    title: "Ops",
    blurb:
      "Screens for the ops features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./ops"),
  },
  {
    slug: "path42",
    title: "PATH: AB: Learning Paths and Personalization",
    blurb:
      "Screens for the path: ab: learning paths and personalization features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./path42"),
  },
  {
    slug: "performance-ops",
    title: "Performance and capacity",
    blurb: "Caching, query advice, load and capacity tools.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./performance-ops"),
  },
  {
    slug: "performance-checks",
    title: "Performance checks",
    blurb: "Speed, load and health measures for the system.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./performance-checks"),
  },
  {
    slug: "portfolio",
    title: "Portfolio",
    blurb: "Build, review and share your portfolio of evidence.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./portfolio"),
  },
  {
    slug: "quality-reviews",
    title: "QA: AP: Academic Coordination and Quality Assurance",
    blurb:
      "Screens for the qa: ap: academic coordination and quality assurance features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./quality-reviews"),
  },
  {
    slug: "quiz-attempts",
    title: "QUIZ: N: Quizzes and Formative Assessments",
    blurb:
      "Screens for the quiz: n: quizzes and formative assessments features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./quiz-attempts"),
  },
  {
    slug: "quality-assurance",
    title: "Quality assurance",
    blurb: "Reviews, audits and corrective actions.",
    portals: ["trainer", "admin"],
    load: () => import("./quality-assurance"),
  },
  {
    slug: "question-bank",
    title: "Question bank",
    blurb: "Write, review, tag and reuse questions.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./question-bank"),
  },
  {
    slug: "quizzes",
    title: "Quizzes",
    blurb: "Build quizzes, sit them, and read the results.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./quizzes"),
  },
  {
    slug: "rpt40",
    title: "RPT: AN: Reports and Institutional Analytics",
    blurb:
      "Screens for the rpt: an: reports and institutional analytics features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./rpt40"),
  },
  {
    slug: "registry-office",
    title: "Registry office",
    blurb: "Registration, records and student status work for the registry.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./registry-office"),
  },
  {
    slug: "releases",
    title: "Releases and change control",
    blurb: "Release plans, change requests and deployment records.",
    portals: ["admin"],
    load: () => import("./releases"),
  },
  {
    slug: "reports",
    title: "Reports",
    blurb:
      "Screens for the reports features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./reports"),
  },
  {
    slug: "research",
    title: "Research",
    blurb:
      "Screens for the research features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./research"),
  },
  {
    slug: "role-permissions",
    title: "Role permissions",
    blurb:
      "Screens for the role permissions features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./role-permissions"),
  },
  {
    slug: "regulatory-reports",
    title: "SEC: AJ: Security and Privacy",
    blurb:
      "Screens for the sec: aj: security and privacy features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./regulatory-reports"),
  },
  {
    slug: "sim37",
    title: "SIM: S: Virtual Practical Learning and Simulation Integration",
    blurb:
      "Screens for the sim: s: virtual practical learning and simulation integration features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./sim37"),
  },
  {
    slug: "skl42",
    title: "SKL: AW: Digital Skills and Practice Activities",
    blurb:
      "Screens for the skl: aw: digital skills and practice activities features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./skl42"),
  },
  {
    slug: "search-arch",
    title: "SRCH: AV: Content Discovery and Search",
    blurb:
      "Screens for the srch: av: content discovery and search features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./search-arch"),
  },
  {
    slug: "support-kb",
    title: "SUP: X: Messaging and Student Support",
    blurb:
      "Screens for the sup: x: messaging and student support features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./support-kb"),
  },
  {
    slug: "search",
    title: "Search",
    blurb: "Search settings, saved searches and result quality.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./search"),
  },
  {
    slug: "security-checks",
    title: "Security checks",
    blurb: "Security scans and reviews.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./security-checks"),
  },
  {
    slug: "security-controls",
    title: "Security controls",
    blurb: "Protection settings and audits.",
    portals: ["admin"],
    load: () => import("./security-controls"),
  },
  {
    slug: "security-ops",
    title: "Security operations",
    blurb: "Security settings, reviews, keys and incident tools.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./security-ops"),
  },
  {
    slug: "self-service-2",
    title: "Self service 2",
    blurb:
      "Screens for the self service 2 features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./self-service-2"),
  },
  {
    slug: "student-hub",
    title: "Student learning hub",
    blurb:
      "Resume where you left off, goals, study plan, reminders, calendars, feedback replies, study groups and certificates.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./student-hub"),
  },
  {
    slug: "support-desk",
    title: "Support desk",
    blurb: "Tickets, knowledge base and service levels.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./support-desk"),
  },
  {
    slug: "insights",
    title: "TRN: L: Trainer and Instructor Workspace",
    blurb:
      "Screens for the trn: l: trainer and instructor workspace features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./insights"),
  },
  {
    slug: "trainer-self",
    title: "TRN: L: Trainer and Instructor Workspace",
    blurb:
      "Screens for the trn: l: trainer and instructor workspace features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./trainer-self"),
  },
  {
    slug: "ux40",
    title: "UX: BB: Usability and User Experience",
    blurb:
      "Screens for the ux: bb: usability and user experience features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./ux40"),
  },
  {
    slug: "wellbeing",
    title: "Wellbeing and support",
    blurb: "Counselling, check-ins, support requests and welfare tools.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./wellbeing"),
  },
  // A49-GEN-END
  // A50-GEN-START (written by scripts/gen-a50-specs.py)
  {
    slug: "int45-more",
    title: "AI Integrity, Originality, and Academic Honesty (A45 tools)",
    blurb:
      "Screens for the ai integrity, originality, and academic honesty (a45 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./int45-more"),
  },
  {
    slug: "int46-more",
    title: "AI Integrity, Originality, and Academic Honesty (A46 tools)",
    blurb:
      "Screens for the ai integrity, originality, and academic honesty (a46 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./int46-more"),
  },
  {
    slug: "integrity-more",
    title: "AI Integrity, Originality, and Academic Honesty (integrity tools)",
    blurb:
      "Screens for the ai integrity, originality, and academic honesty (integrity tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./integrity-more"),
  },
  {
    slug: "ai45-more",
    title: "AI-Powered Learning (A45 tools)",
    blurb:
      "Screens for the ai-powered learning (a45 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./ai45-more"),
  },
  {
    slug: "aitrust45-more",
    title: "AI-Powered Learning (A45 tools)",
    blurb:
      "Screens for the ai-powered learning (a45 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./aitrust45-more"),
  },
  {
    slug: "ai46-more",
    title: "AI-Powered Learning (A46 tools)",
    blurb:
      "Screens for the ai-powered learning (a46 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./ai46-more"),
  },
  {
    slug: "role-permissions-more",
    title: "AI-Powered Learning (role permissions tools)",
    blurb:
      "Screens for the ai-powered learning (role permissions tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./role-permissions-more"),
  },
  {
    slug: "compliance-more",
    title: "Academic Coordination and Quality Assurance (compliance tools)",
    blurb:
      "Screens for the academic coordination and quality assurance (compliance tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./compliance-more"),
  },
  {
    slug: "quality-reviews-more",
    title: "Academic Coordination and Quality Assurance (quality reviews tools)",
    blurb:
      "Screens for the academic coordination and quality assurance (quality reviews tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./quality-reviews-more"),
  },
  {
    slug: "access-control-more",
    title: "Access control (more tools)",
    blurb: "Permissions, approvals and audit of who may do what.",
    portals: ["admin"],
    load: () => import("./access-control-more"),
  },
  {
    slug: "accreditation-more",
    title: "Accreditation (more tools)",
    blurb: "Accreditation evidence and reviews.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./accreditation-more"),
  },
  {
    slug: "self-service-more",
    title: "Assignments and Coursework (self service tools)",
    blurb:
      "Screens for the assignments and coursework (self service tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./self-service-more"),
  },
  {
    slug: "attendance-ops-more",
    title: "Attendance and Participation (attendance ops tools)",
    blurb:
      "Screens for the attendance and participation (attendance ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "admin"],
    load: () => import("./attendance-ops-more"),
  },
  {
    slug: "audit-more",
    title: "Audit (more tools)",
    blurb:
      "Screens for the audit (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./audit-more"),
  },
  {
    slug: "gamification-more",
    title: "Badges and rewards (more tools)",
    blurb: "Badges, points, streaks and leaderboards.",
    portals: ["admin"],
    load: () => import("./gamification-more"),
  },
  {
    slug: "cal40-more",
    title: "Calendar, Scheduling, and Deadlines (A40 tools)",
    blurb:
      "Screens for the calendar, scheduling, and deadlines (a40 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./cal40-more"),
  },
  {
    slug: "certificate-ops-more",
    title: "Certificates, Badges, and Achievements (certificate ops tools)",
    blurb:
      "Screens for the certificates, badges, and achievements (certificate ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./certificate-ops-more"),
  },
  {
    slug: "credentials-more",
    title: "Certificates, Badges, and Achievements (credentials tools)",
    blurb:
      "Screens for the certificates, badges, and achievements (credentials tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./credentials-more"),
  },
  {
    slug: "community-more",
    title: "Community (more tools)",
    blurb:
      "Screens for the community (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./community-more"),
  },
  {
    slug: "course-lifecycle-more",
    title: "Course and Programme Management (course lifecycle tools)",
    blurb:
      "Screens for the course and programme management (course lifecycle tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./course-lifecycle-more"),
  },
  {
    slug: "learning-paths-more",
    title: "Course and Programme Management (learning paths tools)",
    blurb:
      "Screens for the course and programme management (learning paths tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./learning-paths-more"),
  },
  {
    slug: "registry-more",
    title: "Course and Programme Management (registry tools)",
    blurb:
      "Screens for the course and programme management (registry tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./registry-more"),
  },
  {
    slug: "curriculum-more",
    title: "Curriculum (more tools)",
    blurb:
      "Screens for the curriculum (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./curriculum-more"),
  },
  {
    slug: "competency-map-more",
    title: "Curriculum, Competency, and Outcome Management (competency map tools)",
    blurb:
      "Screens for the curriculum, competency, and outcome management (competency map tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./competency-map-more"),
  },
  {
    slug: "competency-more",
    title: "Curriculum, Competency, and Outcome Management (competency tools)",
    blurb:
      "Screens for the curriculum, competency, and outcome management (competency tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./competency-more"),
  },
  {
    slug: "curriculum-reports-more",
    title: "Curriculum, Competency, and Outcome Management (curriculum reports tools)",
    blurb:
      "Screens for the curriculum, competency, and outcome management (curriculum reports tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./curriculum-reports-more"),
  },
  {
    slug: "data37-more",
    title: "Data Import, Export, and Migration (A37 tools)",
    blurb:
      "Screens for the data import, export, and migration (a37 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./data37-more"),
  },
  {
    slug: "data-export-more",
    title: "Data Import, Export, and Migration (data export tools)",
    blurb:
      "Screens for the data import, export, and migration (data export tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./data-export-more"),
  },
  {
    slug: "dev44-more",
    title: "Developer, API, and Technical Operations (A44 tools)",
    blurb:
      "Screens for the developer, api, and technical operations (a44 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./dev44-more"),
  },
  {
    slug: "skl42-more",
    title: "Digital Skills and Practice Activities (A42 tools)",
    blurb:
      "Screens for the digital skills and practice activities (a42 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./skl42-more"),
  },
  {
    slug: "col44-more",
    title: "Discussion Forums and Collaboration (A44 tools)",
    blurb:
      "Screens for the discussion forums and collaboration (a44 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./col44-more"),
  },
  {
    slug: "peer-review-more",
    title: "Discussion Forums and Collaboration (peer review tools)",
    blurb:
      "Screens for the discussion forums and collaboration (peer review tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./peer-review-more"),
  },
  {
    slug: "documents-more",
    title: "Documents (more tools)",
    blurb:
      "Screens for the documents (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./documents-more"),
  },
  {
    slug: "employers-more",
    title: "Employers (more tools)",
    blurb:
      "Screens for the employers (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./employers-more"),
  },
  {
    slug: "exam-ops-more",
    title: "Examinations and Summative Assessment (exam ops tools)",
    blurb:
      "Screens for the examinations and summative assessment (exam ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./exam-ops-more"),
  },
  {
    slug: "extn44-more",
    title: "Extensibility and Future Expansion (A44 tools)",
    blurb:
      "Screens for the extensibility and future expansion (a44 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./extn44-more"),
  },
  {
    slug: "media-more",
    title: "File Management and Digital Assets (media tools)",
    blurb:
      "Screens for the file management and digital assets (media tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./media-more"),
  },
  {
    slug: "finance-more",
    title: "Finance (more tools)",
    blurb:
      "Screens for the finance (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./finance-more"),
  },
  {
    slug: "governance-more",
    title: "Governance (more tools)",
    blurb:
      "Screens for the governance (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./governance-more"),
  },
  {
    slug: "grade-ops-more",
    title: "Grading, Gradebook, and Results (grade ops tools)",
    blurb:
      "Screens for the grading, gradebook, and results (grade ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./grade-ops-more"),
  },
  {
    slug: "lms-extras-more",
    title: "Grading, Gradebook, and Results (lms extras tools)",
    blurb:
      "Screens for the grading, gradebook, and results (lms extras tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./lms-extras-more"),
  },
  {
    slug: "inventory-more",
    title: "Inventory (more tools)",
    blurb:
      "Screens for the inventory (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./inventory-more"),
  },
  {
    slug: "knowledge-base-more",
    title: "Knowledge base (more tools)",
    blurb:
      "Screens for the knowledge base (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./knowledge-base-more"),
  },
  {
    slug: "access-review-more",
    title: "LMS Administration (access review tools)",
    blurb:
      "Screens for the lms administration (access review tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./access-review-more"),
  },
  {
    slug: "admin-overview-more",
    title: "LMS Administration (admin overview tools)",
    blurb:
      "Screens for the lms administration (admin overview tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./admin-overview-more"),
  },
  {
    slug: "ops-more",
    title: "LMS Administration (ops tools)",
    blurb:
      "Screens for the lms administration (ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./ops-more"),
  },
  {
    slug: "ana42-more",
    title: "Learning Analytics and Early Intervention (A42 tools)",
    blurb:
      "Screens for the learning analytics and early intervention (a42 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./ana42-more"),
  },
  {
    slug: "analytics-compare-more",
    title: "Learning Analytics and Early Intervention (analytics compare tools)",
    blurb:
      "Screens for the learning analytics and early intervention (analytics compare tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./analytics-compare-more"),
  },
  {
    slug: "insights-more",
    title: "Learning Analytics and Early Intervention (insights tools)",
    blurb:
      "Screens for the learning analytics and early intervention (insights tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./insights-more"),
  },
  {
    slug: "path42-more",
    title: "Learning Paths and Personalization (A42 tools)",
    blurb:
      "Screens for the learning paths and personalization (a42 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./path42-more"),
  },
  {
    slug: "ledger-more",
    title: "Ledger (more tools)",
    blurb:
      "Screens for the ledger (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./ledger-more"),
  },
  {
    slug: "cnt43-more",
    title: "Lesson and Content Authoring (A43 tools)",
    blurb:
      "Screens for the lesson and content authoring (a43 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./cnt43-more"),
  },
  {
    slug: "live43-more",
    title: "Live Classes and Virtual Classrooms (A43 tools)",
    blurb:
      "Screens for the live classes and virtual classrooms (a43 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./live43-more"),
  },
  {
    slug: "live-ops-more",
    title: "Live Classes and Virtual Classrooms (live ops tools)",
    blurb:
      "Screens for the live classes and virtual classrooms (live ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./live-ops-more"),
  },
  {
    slug: "office-hours-more",
    title: "Live Classes and Virtual Classrooms (office hours tools)",
    blurb:
      "Screens for the live classes and virtual classrooms (office hours tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./office-hours-more"),
  },
  {
    slug: "me-more",
    title: "Me (more tools)",
    blurb:
      "Screens for the me (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./me-more"),
  },
  {
    slug: "support-more",
    title: "Messaging and Student Support (support tools)",
    blurb:
      "Screens for the messaging and student support (support tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./support-more"),
  },
  {
    slug: "support-workflow-more",
    title: "Messaging and Student Support (support workflow tools)",
    blurb:
      "Screens for the messaging and student support (support workflow tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./support-workflow-more"),
  },
  {
    slug: "mob43-more",
    title: "Mobile Learning and Offline Support (A43 tools)",
    blurb:
      "Screens for the mobile learning and offline support (a43 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./mob43-more"),
  },
  {
    slug: "mob44-more",
    title: "Mobile Learning and Offline Support (A44 tools)",
    blurb:
      "Screens for the mobile learning and offline support (a44 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./mob44-more"),
  },
  {
    slug: "notices-more",
    title: "Notices (more tools)",
    blurb:
      "Screens for the notices (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./notices-more"),
  },
  {
    slug: "notifications-more",
    title: "Notifications (more tools)",
    blurb:
      "Screens for the notifications (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./notifications-more"),
  },
  {
    slug: "procurement-more",
    title: "Procurement (more tools)",
    blurb:
      "Screens for the procurement (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./procurement-more"),
  },
  {
    slug: "programmes-more",
    title: "Programmes (more tools)",
    blurb:
      "Screens for the programmes (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./programmes-more"),
  },
  {
    slug: "exams-more",
    title: "Question Bank and Item Management (exams tools)",
    blurb:
      "Screens for the question bank and item management (exams tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./exams-more"),
  },
  {
    slug: "quiz-attempts-more",
    title: "Quizzes and Formative Assessments (quiz attempts tools)",
    blurb:
      "Screens for the quizzes and formative assessments (quiz attempts tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./quiz-attempts-more"),
  },
  {
    slug: "quizzes-v2-more",
    title: "Quizzes and Formative Assessments (quizzes v2 tools)",
    blurb:
      "Screens for the quizzes and formative assessments (quizzes v2 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./quizzes-v2-more"),
  },
  {
    slug: "releases-more",
    title: "Releases and change control (more tools)",
    blurb: "Release plans, change requests and deployment records.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./releases-more"),
  },
  {
    slug: "reports-more",
    title: "Reports (more tools)",
    blurb:
      "Screens for the reports (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./reports-more"),
  },
  {
    slug: "research-more",
    title: "Research (more tools)",
    blurb:
      "Screens for the research (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./research-more"),
  },
  {
    slug: "access-ops-more",
    title: "Roles, Permissions, and Access Control (access ops tools)",
    blurb:
      "Screens for the roles, permissions, and access control (access ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./access-ops-more"),
  },
  {
    slug: "learning-analytics-more",
    title: "Security and Privacy (learning analytics tools)",
    blurb:
      "Screens for the security and privacy (learning analytics tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./learning-analytics-more"),
  },
  {
    slug: "simulation-more",
    title: "Simulation (more tools)",
    blurb:
      "Screens for the simulation (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./simulation-more"),
  },
  {
    slug: "assignments-v2-more",
    title: "Student Enrolment and Learning Access (assignments v2 tools)",
    blurb:
      "Screens for the student enrolment and learning access (assignments v2 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./assignments-v2-more"),
  },
  {
    slug: "content-more",
    title: "Student Enrolment and Learning Access (content tools)",
    blurb:
      "Screens for the student enrolment and learning access (content tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./content-more"),
  },
  {
    slug: "courses-more",
    title: "Student Enrolment and Learning Access (courses tools)",
    blurb:
      "Screens for the student enrolment and learning access (courses tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./courses-more"),
  },
  {
    slug: "enrolment-ops-more",
    title: "Student Enrolment and Learning Access (enrolment ops tools)",
    blurb:
      "Screens for the student enrolment and learning access (enrolment ops tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./enrolment-ops-more"),
  },
  {
    slug: "enrolment-requests-more",
    title: "Student Enrolment and Learning Access (enrolment requests tools)",
    blurb:
      "Screens for the student enrolment and learning access (enrolment requests tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./enrolment-requests-more"),
  },
  {
    slug: "results-approval-more",
    title: "Student Enrolment and Learning Access (results approval tools)",
    blurb:
      "Screens for the student enrolment and learning access (results approval tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./results-approval-more"),
  },
  {
    slug: "scorm-more",
    title: "Student Enrolment and Learning Access (scorm tools)",
    blurb:
      "Screens for the student enrolment and learning access (scorm tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./scorm-more"),
  },
  {
    slug: "apl40-more",
    title: "Student Feedback and Appeals (A40 tools)",
    blurb:
      "Screens for the student feedback and appeals (a40 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./apl40-more"),
  },
  {
    slug: "badges-more",
    title: "Student Learning Experience (badges tools)",
    blurb:
      "Screens for the student learning experience (badges tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./badges-more"),
  },
  {
    slug: "portfolio-review-more",
    title: "Student Portfolios and Evidence (portfolio review tools)",
    blurb:
      "Screens for the student portfolios and evidence (portfolio review tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./portfolio-review-more"),
  },
  {
    slug: "wellbeing-more-eing",
    title: "Student Wellbeing and Learning Support (wellbeing tools)",
    blurb:
      "Screens for the student wellbeing and learning support (wellbeing tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./wellbeing-more-eing"),
  },
  {
    slug: "student-hub-more",
    title: "Student learning hub (more tools)",
    blurb:
      "Resume where you left off, goals, study plan, reminders, calendars, feedback replies, study groups and certificates.",
    portals: ["student"],
    load: () => import("./student-hub-more"),
  },
  {
    slug: "students-more",
    title: "Students (more tools)",
    blurb:
      "Screens for the students (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./students-more"),
  },
  {
    slug: "support-desk-more",
    title: "Support desk (more tools)",
    blurb: "Tickets, knowledge base and service levels.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./support-desk-more"),
  },
  {
    slug: "tst45-more",
    title: "Testing and Quality Control (A45 tools)",
    blurb:
      "Screens for the testing and quality control (a45 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./tst45-more"),
  },
  {
    slug: "tst46-more",
    title: "Testing and Quality Control (A46 tools)",
    blurb:
      "Screens for the testing and quality control (a46 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./tst46-more"),
  },
  {
    slug: "ux40-more",
    title: "Usability and User Experience (A40 tools)",
    blurb:
      "Screens for the usability and user experience (a40 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./ux40-more"),
  },
  {
    slug: "auth-more",
    title: "User Accounts, Authentication, and Identity (auth tools)",
    blurb:
      "Screens for the user accounts, authentication, and identity (auth tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./auth-more"),
  },
  {
    slug: "security-events-more",
    title: "User Accounts, Authentication, and Identity (security events tools)",
    blurb:
      "Screens for the user accounts, authentication, and identity (security events tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./security-events-more"),
  },
  {
    slug: "dash40-more",
    title: "User Profiles and Dashboards (A40 tools)",
    blurb:
      "Screens for the user profiles and dashboards (a40 tools) features: every action the backend offers, with the fields it expects.",
    portals: ["admin"],
    load: () => import("./dash40-more"),
  },
  {
    slug: "dashboard-widgets-more",
    title: "User Profiles and Dashboards (dashboard widgets tools)",
    blurb:
      "Screens for the user profiles and dashboards (dashboard widgets tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student"],
    load: () => import("./dashboard-widgets-more"),
  },
  {
    slug: "integration-vbl-more",
    title: "Virtual Practical Learning and Simulation Integration (integration vbl tools)",
    blurb:
      "Screens for the virtual practical learning and simulation integration (integration vbl tools) features: every action the backend offers, with the fields it expects.",
    portals: ["trainer", "admin"],
    load: () => import("./integration-vbl-more"),
  },
  {
    slug: "viva-more",
    title: "Viva (more tools)",
    blurb:
      "Screens for the viva (more tools) features: every action the backend offers, with the fields it expects.",
    portals: ["student", "trainer", "admin"],
    load: () => import("./viva-more"),
  },
  {
    slug: "wellbeing-more",
    title: "Wellbeing and support (more tools)",
    blurb: "Counselling, check-ins, support requests and welfare tools.",
    portals: ["admin"],
    load: () => import("./wellbeing-more"),
  },
  // A50-GEN-END
];
export const FEATURE_INDEX: Meta[] = RAW_INDEX.map((m) => ({
  ...m,
  ...friendly(m.slug, m.title, m.blurb),
}));

export function useSpec(slug: string) {
  const [spec, setSpec] = useState<FeatureSpec | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setSpec(null);
    setErr("");
    const m = FEATURE_INDEX.find((f) => f.slug === slug);
    if (!m) {
      setErr("That page does not exist.");
      return;
    }
    let live = true;
    m.load()
      .then(
        (x) =>
          live && setSpec({ ...x.default, ...friendly(slug, x.default.title, x.default.blurb) }),
      )
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [slug]);
  return { spec, err };
}
