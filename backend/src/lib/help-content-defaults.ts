// A39 ONB — the starter help content: onboarding checklists and tutorials written against this platform's real pages. Seeded once (existing articles are never overwritten, so edits made by staff survive). Each definition is owned by one feature service.
import type { ArticleInput, TemplateItem } from "./a39-onb-rules.js";
export const STUDENT_CHECKLIST: TemplateItem[] = [
  {
    key: "profile",
    title: "Check your profile details",
    detail: "Open Profile and confirm your name, phone number and next of kin.",
    required: true,
  },
  {
    key: "navigate",
    title: "Take the course navigation tour",
    detail: "Find your courses, units and lessons.",
    required: true,
    helpSlug: "tutorial-course-navigation",
  },
  {
    key: "privacy",
    title: "Read how your data is used",
    detail: "Open Privacy and review your consents.",
    required: true,
  },
  {
    key: "integrity",
    title: "Read the academic integrity guidance",
    detail: "Understand what counts as your own work.",
    required: true,
    helpSlug: "guidance-academic-integrity",
  },
  {
    key: "submit",
    title: "Learn how to submit an assignment",
    detail: "Practise the steps before your first deadline.",
    required: false,
    helpSlug: "tutorial-assignment-submission",
  },
  {
    key: "quiz",
    title: "Learn how quizzes work",
    detail: "Timers, attempts and saving answers.",
    required: false,
    helpSlug: "tutorial-quiz-taking",
  },
  {
    key: "library",
    title: "Try the digital library",
    detail: "Search for one title and open it.",
    required: false,
    helpSlug: "tutorial-library-usage",
  },
  {
    key: "accessibility",
    title: "Review accessibility settings",
    detail: "Text size, contrast and captions.",
    required: false,
    helpSlug: "guidance-accessibility",
  },
];
export const TRAINER_CHECKLIST: TemplateItem[] = [
  {
    key: "profile",
    title: "Confirm your profile and contact details",
    detail: "Learners and the office use these to reach you.",
    required: true,
  },
  {
    key: "courses",
    title: "Open the courses assigned to you",
    detail: "Check each unit, lesson and the learners enrolled.",
    required: true,
  },
  {
    key: "design",
    title: "Read the course-design guide",
    detail: "Outcomes, lessons, activities and materials.",
    required: true,
    helpSlug: "guide-trainer-course-design",
  },
  {
    key: "assessment",
    title: "Read the assessment-design guide",
    detail: "Blueprints, marking guides and fairness checks.",
    required: true,
    helpSlug: "guide-assessment-design",
  },
  {
    key: "integrity",
    title: "Read the academic integrity guidance",
    detail: "How cases are raised and handled.",
    required: true,
    helpSlug: "guidance-academic-integrity",
  },
  {
    key: "live",
    title: "Learn to run a live class",
    detail: "Start, record and take attendance.",
    required: false,
    helpSlug: "tutorial-live-class-joining",
  },
  {
    key: "privacy",
    title: "Review the data-protection basics",
    detail: "What you may and may not share about learners.",
    required: true,
  },
];
export const ADMIN_CHECKLIST: TemplateItem[] = [
  {
    key: "profile",
    title: "Confirm your profile and role",
    detail: "Check the role you were given matches your duties.",
    required: true,
  },
  {
    key: "security",
    title: "Turn on two-step sign-in",
    detail: "Open Security and enrol an authenticator.",
    required: true,
  },
  {
    key: "guide",
    title: "Read the administrator operations guide",
    detail: "Daily, weekly and termly routines.",
    required: true,
    helpSlug: "guide-administrator-operations",
  },
  {
    key: "audit",
    title: "Find the audit log",
    detail: "Know where actions are recorded.",
    required: true,
  },
  {
    key: "backup",
    title: "Find the backup and recovery console",
    detail: "Admin console → Registry operations → Backup and recovery.",
    required: false,
  },
  {
    key: "privacy",
    title: "Read the data-protection basics",
    detail: "Handling learner data lawfully.",
    required: true,
  },
];
const T = (
  slug: string,
  title: string,
  summary: string,
  steps: string[],
  audience: string[],
  body: string,
): ArticleInput => ({ slug, kind: "tutorial", title, summary, body, steps, audience });
export const TUTORIAL_COURSE_NAV = T(
  "tutorial-course-navigation",
  "Find your way around a course",
  "Learn where your courses, units, lessons and progress live.",
  [
    "Open Courses from the left menu to see every course you are enrolled in.",
    "Choose a course. The page lists its units in order; completed units show a tick.",
    "Open a unit to see its lessons, files and quizzes.",
    "Use Next and Previous at the bottom of a lesson to move through the unit.",
    "Open Learning to see your progress across all courses.",
    "If a course you expect is missing, open Course registration or contact support.",
  ],
  ["STUDENT"],
  "A short tour of the course pages so you always know where you are and what is next.",
);
export const TUTORIAL_ASSIGNMENT = T(
  "tutorial-assignment-submission",
  "Submit an assignment",
  "Upload your work before the deadline and check it was received.",
  [
    "Open Assignments and choose the assignment. Read the brief and the marking criteria first.",
    "Check the deadline shown at the top. Late work may lose marks.",
    "Write your answer or choose Upload and select your file (PDF or Word works best).",
    "If similarity checking is on, read the notice about how your work will be checked.",
    "Choose Submit. You will see a confirmation with the time of submission.",
    "Return to Assignments later to see the status, feedback and your mark.",
  ],
  ["STUDENT"],
  "Follow these steps for every assignment so nothing is lost at the last minute.",
);
export const TUTORIAL_QUIZ = T(
  "tutorial-quiz-taking",
  "Take a quiz",
  "Know how timing, attempts and saving work before you start.",
  [
    "Open the quiz from its unit and read the instructions: time limit, number of attempts and whether you can go back.",
    "Check your internet connection and close other heavy tabs before you start.",
    "Choose Start. The timer begins and keeps running even if you lose connection.",
    "Answer each question. Your answers save as you go; use the question list to jump around.",
    "Review flagged questions, then choose Submit before time runs out.",
    "After submitting you may see your result straight away or later, as the trainer decided.",
  ],
  ["STUDENT"],
  "Quizzes are timed and some allow only one attempt. This walk-through helps you avoid avoidable mistakes.",
);
export const TUTORIAL_LIVE = T(
  "tutorial-live-class-joining",
  "Join a live class",
  "Get into the live session on time with sound and camera working.",
  [
    "Open your course and find the Live class card for today, or check Events for the schedule.",
    "Test your microphone and speakers from your device settings before the start time.",
    "Choose Join about five minutes early. Allow microphone and camera when the browser asks.",
    "Use the raise-hand button to ask a question; keep your microphone muted otherwise.",
    "Attendance is taken automatically while you are in the session.",
    "If you cannot join, open Support and choose the live-class option so a person can help.",
  ],
  ["STUDENT", "TRAINER"],
  "Live classes run in your browser. This guide covers joining, taking part and what to do if something fails.",
);
export const TUTORIAL_LIBRARY = T(
  "tutorial-library-usage",
  "Use the digital library",
  "Search, open and save titles from the college library.",
  [
    "Open Library from the left menu.",
    "Type a title, author or subject in the search box and press Enter.",
    "Use the filters to narrow by subject or format.",
    "Open a result to read, borrow or add it to a reading list.",
    "Open Library guides to learn how to evaluate sources and cite them.",
    "Ask the librarian from the Help button if you cannot find what you need.",
  ],
  ["STUDENT", "TRAINER"],
  "The library holds books, journals and open resources. Start here to find and use them.",
);
export const GUIDE_AI = T(
  "guide-ai-assistant-usage",
  "Use the AI learning assistant well",
  "What the assistant is for, what it is not for, and how to stay within the rules.",
  [
    "Open the assistant from the learning page. It explains concepts and gives practice questions.",
    "Ask specific questions and include the topic, for example 'Explain double-entry bookkeeping with a market-stall example'.",
    "Check what it tells you against your notes or textbook; it can be wrong.",
    "Never paste assessment questions or personal details into it.",
    "Do not submit text it wrote as your own work. Your trainer may ask you to explain your answer.",
    "If a reply seems harmful or wrong, use the report button so staff can review it.",
  ],
  ["STUDENT", "TRAINER"],
  "The assistant is a study helper. Using it honestly keeps your results yours.",
);
export const GUIDANCE_INTEGRITY: ArticleInput = {
  slug: "guidance-academic-integrity",
  kind: "policy_page",
  title: "Academic integrity: doing your own work",
  summary: "What counts as your own work, what does not, and what happens if a concern is raised.",
  audience: ["ALL"],
  steps: [],
  body: "Your qualification only means something if the work is yours.\n\nYour own work means answers you wrote, in your own words, from what you understand. Quote and reference every source.\n\nNot allowed: copying from another learner or from a website without a reference; letting someone else write or sit an assessment for you; using an AI tool to write work you then submit as yours; sharing exam questions.\n\nAllowed: discussing ideas, using the library, asking your trainer for feedback, and using AI tools only where your trainer says so.\n\nIf a concern is raised you will be told what it is and given a chance to respond before any decision. You may appeal the outcome. Similarity-checking reports are only one piece of evidence.\n\nRead this page, then choose 'I have read this' so your record shows it.",
};
export const GUIDANCE_ACCESSIBILITY: ArticleInput = {
  slug: "guidance-accessibility",
  kind: "policy_page",
  title: "Accessibility and reasonable adjustments",
  summary: "How to change the display for your needs and how to ask for support.",
  audience: ["ALL"],
  steps: [],
  body: "The platform is designed so that everyone can use it.\n\nOpen Accessibility to change text size, contrast and motion, and to turn on captions where they are provided. Every page works with a keyboard: press Tab to move, Enter to choose, and use the skip link at the top to jump to the main content.\n\nVideos should have captions or a transcript. If one does not, tell us and we will fix it.\n\nIf you need an adjustment for learning or assessment, such as extra time or a different format, tell your registrar or counsellor. You do not have to share a diagnosis with your trainers; the office tells them only what they need to know.\n\nRead this page, then choose 'I have read this' so your record shows it.",
};
const G = (
  slug: string,
  title: string,
  summary: string,
  steps: string[],
  audience: string[],
  body: string,
): ArticleInput => ({ slug, kind: "guide", title, summary, body, steps, audience });
export const GUIDE_COURSE_DESIGN = G(
  "guide-trainer-course-design",
  "Designing a course that works",
  "From outcomes to lessons to materials: a practical checklist.",
  [
    "Write 4-8 outcomes that begin 'The learner can…' and that you can actually assess.",
    "Order units so each builds on the one before; give each unit a one-line purpose.",
    "Make every lesson short: one idea, one activity, one check for understanding.",
    "Add materials in more than one form: text, a short video with a transcript, and a practice task.",
    "Add accessibility basics: headings, alt text for images, captions for video, readable colours.",
    "Link each assessment to the outcomes it covers; check every outcome is assessed at least once.",
    "Preview the course as a learner before you publish it.",
  ],
  ["TRAINER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
  "A well-designed course lets a learner always answer three questions: what am I learning, what do I do now, and how will I be assessed?",
);
export const GUIDE_ASSESSMENT_DESIGN = G(
  "guide-assessment-design",
  "Designing fair assessments",
  "Blueprints, marking guides and checks for fairness.",
  [
    "List the outcomes you will assess and how many marks each deserves; this is your blueprint.",
    "Write each question so it tests one outcome and could not be answered by copying a source.",
    "Write the marking guide before you give the assessment: what a full, partial and no-credit answer looks like.",
    "Check timing: could a prepared learner finish comfortably in the time allowed?",
    "Plan reasonable adjustments in advance: extra time, formats, rest breaks.",
    "Mark a few papers twice, or ask a colleague to, and compare before releasing marks.",
    "Give feedback that says what to keep and what to change; record any appeal outcomes.",
  ],
  ["TRAINER", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"],
  "A fair assessment measures what you taught, is marked the same way for everyone, and leaves a record you can defend.",
);
export const GUIDE_ADMIN_OPS = G(
  "guide-administrator-operations",
  "Administrator operations guide",
  "The routines that keep the platform safe, available and compliant.",
  [
    "Daily: open Admin console → Registry operations → Backup and recovery and read 'Attention'. Resolve open alerts.",
    "Daily: open Performance and resilience → Failed jobs (Admin console tab) and clear or escalate anything that failed.",
    "Weekly: review the audit log and any pending configuration changes that need a second person.",
    "Weekly: check Scheduled tasks for anything stale or failing; resume tasks you paused.",
    "Monthly: run a capacity report and read the recommendations; confirm a restore drill is scheduled.",
    "Termly: review role delegations, retire unused accounts, and check help content is within its review date.",
    "Before any change to a setting, state the reason; changes that matter need a second administrator.",
  ],
  ["ADMIN"],
  "These are the routines behind a calm term. Each step names the console page where it is done.",
);
