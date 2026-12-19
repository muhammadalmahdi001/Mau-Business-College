// A65 — every screen added in batch 65 is reachable: a route in App.tsx and a navigation link; admin pages also have a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { canAccessPath } from "./role-access";

const admin = [
  "access-operations-desk",
  "ai-oversight-desk",
  "analytics-trust",
  "attendance-cases-desk",
  "backup-schedules-desk",
  "books-of-account-desk",
  "calendar-desk",
  "certificate-office-desk",
  "competency-catalogue-desk",
  "compliance-evidence-desk",
  "content-review-desk",
  "course-lifecycle-desk",
  "credentials-desk",
  "data-ownership-desk",
  "early-warning-model-desk",
  "exam-bank-desk",
  "exam-day-office-desk",
  "examiner-export-desk",
  "examiner-trail-desk",
  "extension-tools-desk",
  "feedback-quality-desk",
  "file-operations-desk",
  "grade-boundaries-desk",
  "institutional-oversight-desk",
  "institutional-reports-desk",
  "knowledge-sources-desk",
  "kuccps-codes-desk",
  "learner-support-desk",
  "library-staff-desk",
  "library-workbench",
  "media-library-desk",
  "messages-alerts-desk",
  "path-rules-desk",
  "people-lookup-desk",
  "policy-compliance-desk",
  "portfolio-review-desk",
  "practical-office",
  "proctoring-desk",
  "quality-review-cases-desk",
  "question-quality-desk",
  "registrar-actions-desk",
  "regulator-returns-desk",
  "research-office-desk",
  "result-approval-watch-desk",
  "role-dashboards-desk",
  "scheduled-reports-desk",
  "security-privacy-desk",
  "security-resilience-desk",
  "security-scans-privacy-desk",
  "support-actions-desk",
  "trainer-oversight-desk",
  "usability-desk",
];
const trainer = [
  "ai-oversight-desk",
  "analytics-desk",
  "assignment-release-desk",
  "attendance-cases-desk",
  "calendar-desk",
  "competency-records-desk",
  "course-extras-desk",
  "course-workbench",
  "early-warning-scores-desk",
  "exam-bank-desk",
  "exam-day-office-desk",
  "feedback-desk",
  "file-operations-desk",
  "grade-boundaries-desk",
  "knowledge-sources-desk",
  "learner-insight-desk",
  "learner-support-desk",
  "library-workbench",
  "media-library-desk",
  "messages-alerts-desk",
  "my-reading-desk",
  "my-reports",
  "my-research-desk",
  "portfolio-review-desk",
  "practical-assessment",
  "question-quality-desk",
  "quiz-question-tools-desk",
  "referrals-desk",
  "reports-activity-desk",
  "role-dashboards-desk",
  "teaching-practice-desk",
];
const student = [
  "assignment-hand-in-desk",
  "attendance-disputes-desk",
  "course-extras-desk",
  "give-feedback",
  "hand-in-groups-desk",
  "help-and-support-desk",
  "my-documents-desk",
  "my-exam-day-desk",
  "my-learning-desk",
  "my-learning-record-desk",
  "my-path-help-desk",
  "my-reading-desk",
  "my-reports",
  "my-research-desk",
  "my-review-rules-desk",
  "portfolio-care-desk",
  "proctored-exam-desk",
  "sit-exam",
  "study-planner",
];

describe("batch 65 routes", () => {
  it.each(admin)("admin %s has a route, a link and a role entry", (slug) => {
    expect(app).toContain(`path="/admin/${slug}"`);
    expect(adminLinks).toContain(`to: "/admin/${slug}"`);
    expect(roleAccess).toContain(`"/admin/${slug}"`);
  });
  it.each(trainer)("trainer %s has a route and a link", (slug) => {
    expect(app).toContain(`path="/trainer/${slug}"`);
    expect(trainerLinks).toContain(`to: "/trainer/${slug}"`);
  });
  it.each(student)("student %s has a route", (slug) => {
    expect(app).toContain(`path="/student/${slug}"`);
  });
  it("keeps the books of account closed to learning staff", () => {
    expect(canAccessPath("TRAINER", "/admin/books-of-account-desk")).toBe(false);
    expect(canAccessPath("ACCOUNTANT", "/admin/books-of-account-desk")).toBe(true);
  });
  it("lets only external examiners use the examiner export", () => {
    expect(canAccessPath("EXTERNAL_EXAMINER", "/admin/examiner-export-desk")).toBe(true);
    expect(canAccessPath("REGISTRAR", "/admin/examiner-export-desk")).toBe(false);
  });
});
