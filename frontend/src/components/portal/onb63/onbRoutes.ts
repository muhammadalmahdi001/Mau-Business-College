// A63 ONB — every route of /registry-onb39 this desk uses, written out in full so each call is a plain path the register can see.
const get = (path: string) => path;
const send = (path: string, _method: "POST") => path;

export type StepGuide = {
  id: string;
  title: string;
  who: "learner" | "staff";
  intro: string;
  open: string;
  stats: string;
  step: string;
};

export const TUTORIALS: StepGuide[] = [
  {
    id: "navigation",
    title: "Finding my way around a course",
    who: "learner",
    intro: "Where lessons, notes and progress live.",
    open: get("/registry-onb39/tutorials/course-navigation"),
    stats: get("/registry-onb39/tutorials/course-navigation/stats"),
    step: send("/registry-onb39/tutorials/course-navigation/step", "POST"),
  },
  {
    id: "submit",
    title: "Handing in an assignment",
    who: "learner",
    intro: "From drafting to the confirmation message.",
    open: get("/registry-onb39/tutorials/assignment-submission"),
    stats: get("/registry-onb39/tutorials/assignment-submission/stats"),
    step: send("/registry-onb39/tutorials/assignment-submission/step", "POST"),
  },
  {
    id: "quiz",
    title: "Taking a quiz",
    who: "learner",
    intro: "Timers, saving answers and what to do if the connection drops.",
    open: get("/registry-onb39/tutorials/quiz-taking"),
    stats: get("/registry-onb39/tutorials/quiz-taking/stats"),
    step: send("/registry-onb39/tutorials/quiz-taking/step", "POST"),
  },
  {
    id: "live",
    title: "Joining a live class",
    who: "learner",
    intro: "Joining, asking questions and catching up afterwards.",
    open: get("/registry-onb39/tutorials/live-class"),
    stats: get("/registry-onb39/tutorials/live-class/stats"),
    step: send("/registry-onb39/tutorials/live-class/step", "POST"),
  },
  {
    id: "library",
    title: "Using the library",
    who: "learner",
    intro: "Searching, borrowing and reading online.",
    open: get("/registry-onb39/tutorials/library-usage"),
    stats: get("/registry-onb39/tutorials/library-usage/stats"),
    step: send("/registry-onb39/tutorials/library-usage/step", "POST"),
  },
  {
    id: "ai",
    title: "Using the AI assistant well",
    who: "learner",
    intro: "What it is good at, what it must not do for you.",
    open: get("/registry-onb39/tutorials/ai-assistant"),
    stats: get("/registry-onb39/tutorials/ai-assistant/stats"),
    step: send("/registry-onb39/tutorials/ai-assistant/step", "POST"),
  },
];

export const GUIDES: StepGuide[] = [
  {
    id: "course",
    title: "Designing a course",
    who: "staff",
    intro: "Outcomes, units, lessons and the checks before you publish.",
    open: get("/registry-onb39/guides/course-design"),
    stats: get("/registry-onb39/guides/course-design/stats"),
    step: send("/registry-onb39/guides/course-design/step", "POST"),
  },
  {
    id: "assess",
    title: "Designing an assessment",
    who: "staff",
    intro: "Fair, valid and marked the same way by everyone.",
    open: get("/registry-onb39/guides/assessment-design"),
    stats: get("/registry-onb39/guides/assessment-design/stats"),
    step: send("/registry-onb39/guides/assessment-design/step", "POST"),
  },
  {
    id: "ops",
    title: "Running the administration",
    who: "staff",
    intro: "Daily, weekly and term routines for administrators.",
    open: get("/registry-onb39/guides/administrator-operations"),
    stats: get("/registry-onb39/guides/administrator-operations/stats"),
    step: send("/registry-onb39/guides/administrator-operations/step", "POST"),
  },
];

export type Guidance = {
  id: "integrity" | "access";
  title: string;
  intro: string;
  open: string;
  acknowledge: string;
  status: string;
  coverage: string;
};

export const GUIDANCE: Guidance[] = [
  {
    id: "integrity",
    title: "Academic integrity",
    intro: "What honest work means here and what happens when it is broken.",
    open: get("/registry-onb39/guidance/academic-integrity"),
    acknowledge: send("/registry-onb39/guidance/academic-integrity/acknowledge", "POST"),
    status: get("/registry-onb39/guidance/academic-integrity/status"),
    coverage: get("/registry-onb39/guidance/academic-integrity/coverage"),
  },
  {
    id: "access",
    title: "Accessibility guidance",
    intro: "How we make learning possible for everyone, and how to ask for help.",
    open: get("/registry-onb39/guidance/accessibility"),
    acknowledge: send("/registry-onb39/guidance/accessibility/acknowledge", "POST"),
    status: get("/registry-onb39/guidance/accessibility/status"),
    coverage: get("/registry-onb39/guidance/accessibility/coverage"),
  },
];

export type Checklist = {
  id: "student" | "trainer" | "administrator";
  title: string;
  open: string;
  start: string;
  tick: string;
  template: string;
};

export const CHECKLISTS: Checklist[] = [
  {
    id: "student",
    title: "Getting started as a learner",
    open: get("/registry-onb39/student-onboarding"),
    start: send("/registry-onb39/student-onboarding/start", "POST"),
    tick: send("/registry-onb39/student-onboarding/tick", "POST"),
    template: send("/registry-onb39/student-onboarding/template", "POST"),
  },
  {
    id: "trainer",
    title: "Getting started as a trainer",
    open: get("/registry-onb39/trainer-onboarding"),
    start: send("/registry-onb39/trainer-onboarding/start", "POST"),
    tick: send("/registry-onb39/trainer-onboarding/tick", "POST"),
    template: send("/registry-onb39/trainer-onboarding/template", "POST"),
  },
  {
    id: "administrator",
    title: "Getting started as an administrator",
    open: get("/registry-onb39/administrator-onboarding"),
    start: send("/registry-onb39/administrator-onboarding/start", "POST"),
    tick: send("/registry-onb39/administrator-onboarding/tick", "POST"),
    template: send("/registry-onb39/administrator-onboarding/template", "POST"),
  },
];

export const O = {
  troubleshooting: get("/registry-onb39/troubleshooting"),
  feedback: send("/registry-onb39/troubleshooting/feedback", "POST"),
  weakSpots: get("/registry-onb39/troubleshooting/weak-spots"),
  audience: send("/registry-onb39/articles/audience", "POST"),
  stalled: get("/registry-onb39/onboarding-tracking/stalled"),
  ticket: send("/registry-onb39/escalation/ticket", "POST"),
};
