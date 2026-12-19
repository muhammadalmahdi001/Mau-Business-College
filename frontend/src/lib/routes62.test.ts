// A62 — every screen added in batch 62 is reachable: a route, a navigation link and (for admin pages) a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const admin = [
  "testing-desk",
  "authoring-studio",
  "administration-desk",
  "discussion-desk",
  "developer-desk",
  "performance-desk",
  "release-desk",
  "ai-desk",
];
const trainer = ["acceptance-testing", "authoring-studio", "discussion-desk", "ai-desk"];
const student = ["acceptance-testing", "discussion-desk"];

describe("batch 62 routes", () => {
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
});
