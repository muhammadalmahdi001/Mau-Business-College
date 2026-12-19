// A58 — every screen added in batch 58 is reachable: it has a route, a navigation link and (for admin pages) a role entry; and the staff-only screens stay closed to learners.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import security from "../components/portal/SecurityCentre.tsx?raw";
import roleAccess from "./role-access.ts?raw";
import navGroups from "./nav-groups.ts?raw";
import { canAccessPath } from "./role-access";

const files: Record<string, string> = {
  "pages/admin/adminLinks.ts": adminLinks,
  "pages/student/studentLinks.ts": studentLinks,
  "pages/trainer/trainerLinks.ts": trainerLinks,
  "lib/role-access.ts": roleAccess,
};
const src = (p: string) => files[p];

const admin = [
  "access-desk",
  "identity-desk",
  "data-desk",
  "continuity-desk",
  "privacy-office",
  "delivery-desk",
  "file-governance",
  "message-studio",
  "my-security",
  "my-privacy",
  "my-notifications",
  "my-files",
];
const student = ["security", "notification-settings", "files", "course-files"];
const trainer = [
  "security",
  "privacy",
  "notification-settings",
  "message-studio",
  "files",
  "course-files",
];

describe("batch 58 routes", () => {
  it.each(admin)("admin /%s has a route and a navigation link", (slug) => {
    expect(app).toContain(`path="/admin/${slug}"`);
    expect(src("pages/admin/adminLinks.ts")).toContain(`/admin/${slug}`);
  });
  it.each(student)("student /%s has a route and a navigation link", (slug) => {
    expect(app).toContain(`path="/student/${slug}"`);
    expect(src("pages/student/studentLinks.ts")).toContain(`/student/${slug}`);
  });
  it.each(trainer)("trainer /%s has a route and a navigation link", (slug) => {
    expect(app).toContain(`path="/trainer/${slug}"`);
    expect(src("pages/trainer/trainerLinks.ts")).toContain(`/trainer/${slug}`);
  });
});

describe("student privacy page", () => {
  it("is routed and reachable from the My Account group", () => {
    expect(app).toContain('path="/student/privacy"');
    expect(app).toContain("StudentPrivacyDesk");
    expect(navGroups).toContain('"privacy"');
  });
});

describe("batch 58 access", () => {
  it.each(admin)("admin /%s is decided by role", (slug) => {
    expect(src("lib/role-access.ts")).toContain(`"/admin/${slug}"`);
  });
  it("lets the ICT office into every desk", () => {
    for (const slug of [
      "access-desk",
      "identity-desk",
      "data-desk",
      "continuity-desk",
      "privacy-office",
      "delivery-desk",
      "file-governance",
    ]) {
      expect(canAccessPath("ICT_ADMIN", `/admin/${slug}`)).toBe(true);
    }
  });
  it("keeps learners and trainers out of admin desks", () => {
    for (const role of ["STUDENT", "TRAINER", "OBSERVER"]) {
      expect(canAccessPath(role, "/admin/access-desk")).toBe(false);
      expect(canAccessPath(role, "/admin/continuity-desk")).toBe(false);
      expect(canAccessPath(role, "/admin/privacy-office")).toBe(false);
    }
  });
  it("keeps the continuity desk to oversight roles", () => {
    expect(canAccessPath("FINANCE_OFFICER", "/admin/continuity-desk")).toBe(false);
    expect(canAccessPath("AUDITOR", "/admin/continuity-desk")).toBe(true);
  });
  it("gives every staff role their own security, privacy, notification and file pages", () => {
    for (const slug of ["my-security", "my-privacy", "my-notifications", "my-files"]) {
      expect(canAccessPath("LIBRARIAN", `/admin/${slug}`)).toBe(true);
      expect(canAccessPath("STUDENT", `/admin/${slug}`)).toBe(false);
    }
  });
  it("keeps learner pages for learners", () => {
    expect(canAccessPath("STUDENT", "/student/security")).toBe(true);
    expect(canAccessPath("TRAINER", "/student/security")).toBe(false);
    expect(canAccessPath("TRAINER", "/trainer/message-studio")).toBe(true);
    expect(canAccessPath("STUDENT", "/trainer/message-studio")).toBe(false);
  });
});

describe("shared screens", () => {
  it("never draws a QR code from a service outside the college for the two-step secret", () => {
    expect(security).not.toMatch(/QrCode/);
    expect(security).not.toMatch(/api\.qrserver|chart\.googleapis/);
  });
});
