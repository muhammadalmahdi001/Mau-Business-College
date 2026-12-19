// A61 — every screen added in batch 61 is reachable: a route, a navigation link and (for admin pages) a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { canAccessPath } from "./role-access";

const admin = ["question-bank", "quality-desk", "exam-office", "security-desk"];
const trainer = ["question-bank", "quiz-studio", "quality-desk", "exam-office", "report-incident"];

describe("batch 61 routes", () => {
  it.each(admin)("admin /%s has a route, a link and a role entry", (slug) => {
    expect(app).toContain(`path="/admin/${slug}"`);
    expect(adminLinks).toContain(`/admin/${slug}`);
    expect(roleAccess).toContain(`"/admin/${slug}"`);
  });
  it.each(trainer)("trainer /%s has a route and a link", (slug) => {
    expect(app).toContain(`path="/trainer/${slug}"`);
    expect(trainerLinks).toContain(`/trainer/${slug}`);
  });
  it("keeps the security desk closed to examination staff", () => {
    expect(canAccessPath("EXAMINATION_OFFICER", "/admin/security-desk")).toBe(false);
    expect(canAccessPath("ICT_ADMIN", "/admin/security-desk")).toBe(true);
  });
});
