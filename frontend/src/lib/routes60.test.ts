// A60 — every screen added in batch 60 is reachable: it has a route, a navigation link and (for admin pages) a role entry; access stays closed to the wrong roles.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { canAccessPath } from "./role-access";

const admin = [
  "platform-desk",
  "extensions-desk",
  "customise-desk",
  "my-settings",
  "examiner-evidence",
  "reports-hub",
  "export-desk",
  "data-governance",
  "performance-desk",
];
const student = ["my-settings", "my-data", "reassessments", "course-documents"];
const trainer = ["my-settings", "course-structure", "build-kit", "reassessments"];

describe("batch 60 routes", () => {
  it.each(admin)("admin /%s has a route, a link and a role entry", (slug) => {
    expect(app).toContain(`path="/admin/${slug}"`);
    expect(adminLinks).toContain(`/admin/${slug}`);
    expect(roleAccess).toContain(`"/admin/${slug}"`);
  });
  it.each(student)("student /%s has a route and a link", (slug) => {
    expect(app).toContain(`path="/student/${slug}"`);
    expect(studentLinks).toContain(`/student/${slug}`);
  });
  it.each(trainer)("trainer /%s has a route and a link", (slug) => {
    expect(app).toContain(`path="/trainer/${slug}"`);
    expect(trainerLinks).toContain(`/trainer/${slug}`);
  });
});

describe("batch 60 access", () => {
  it("keeps the extensions desk to administrators", () => {
    expect(canAccessPath("ICT_ADMIN", "/admin/extensions-desk")).toBe(true);
    expect(canAccessPath("REGISTRAR", "/admin/extensions-desk")).toBe(false);
  });
  it("lets an external examiner reach the evidence review but not the platform desk", () => {
    expect(canAccessPath("EXTERNAL_EXAMINER", "/admin/examiner-evidence")).toBe(true);
    expect(canAccessPath("EXTERNAL_EXAMINER", "/admin/platform-desk")).toBe(false);
  });
});
