// A66 — every screen added in batch 66 is reachable: a route, a navigation link and (for admin pages) a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { canAccessPath } from "./role-access";

const admin = [
  "assessment-snapshots-desk",
  "audit-permissions-desk",
  "badge-studio-desk",
  "campus-events-desk",
  "export-jobs-desk",
  "stores-refunds-desk",
  "lifecycle-desk",
  "migration-check-desk",
  "oral-review-desk",
  "path-viewer-desk",
  "placement-matches-desk",
  "privacy-register-desk",
  "report-hub-desk",
  "support-queue-desk",
];
const trainer = [
  "assessment-snapshots-desk",
  "badge-award-desk",
  "embeds-desk",
  "help-answers-desk",
  "integrity-cases-desk",
  "oral-review-desk",
  "path-viewer-desk",
  "peer-threads-desk",
  "sign-out-desk",
  "teaching-checks-desk",
];
const student = [
  "ai-privacy-desk",
  "campus-events-desk",
  "help-answers-desk",
  "messages-help-desk",
  "my-paths-desk",
  "my-peer-reviews-desk",
  "rpl-track-desk",
  "sign-out-desk",
  "study-record-desk",
];

describe("batch 66 routes", () => {
  it.each(admin)("admin /%s has a route, a link and a role entry", (slug) => {
    expect(app).toContain(`path="/admin/${slug}"`);
    expect(adminLinks).toContain(`/admin/${slug}`);
    expect(roleAccess).toContain(`"/admin/${slug}"`);
  });
  it.each(trainer)("trainer /%s has a route and a link", (slug) => {
    expect(app).toContain(`path="/trainer/${slug}"`);
    expect(trainerLinks).toContain(`/trainer/${slug}`);
  });
  it.each(student)("student /%s has a route and a link", (slug) => {
    expect(app).toContain(`path="/student/${slug}"`);
    expect(studentLinks).toContain(`/student/${slug}`);
  });
  it("keeps finance desk closed to examination staff", () => {
    expect(canAccessPath("EXAMINATION_OFFICER", "/admin/stores-refunds-desk")).toBe(false);
    expect(canAccessPath("FINANCE_OFFICER", "/admin/stores-refunds-desk")).toBe(true);
  });
  it("lets only the registrar publish events", () => {
    expect(canAccessPath("REGISTRAR", "/admin/campus-events-desk")).toBe(true);
    expect(canAccessPath("TRAINER", "/admin/campus-events-desk")).toBe(false);
  });
});
