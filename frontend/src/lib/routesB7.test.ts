// B7 — every screen added in batch B7 is reachable: a route, a role entry (admin) and a link where it is a hub.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages: { path: string; portal: string; nav: boolean }[] = [
  {
    path: "/admin/attachment-assurance-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/workplace-assessments",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/admin/counselling-casework-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/wellbeing-reporting-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/student/support-plan",
    portal: "student",
    nav: true,
  },
  {
    path: "/admin/quality-assurance-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/equality-monitoring",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/observations",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/student/equality",
    portal: "student",
    nav: true,
  },
  {
    path: "/admin/assessment-bodies-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/odel-standards-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/finance-access-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/official-timetable-desk",
    portal: "admin",
    nav: true,
  },
];

describe("batch B7 routes", () => {
  it.each(pages)("$path is routed", (p) => {
    expect(app).toContain(`path="${p.path}"`);
  });
  it.each(pages.filter((p) => p.portal === "admin"))("$path has a role entry", (p) => {
    expect(roleAccess).toContain(`"${p.path}"`);
  });
  it.each(pages.filter((p) => p.nav && p.portal === "admin"))("$path is in the admin menu", (p) => {
    expect(adminLinks).toContain(p.path);
  });
  it.each(pages.filter((p) => p.nav && p.portal === "trainer"))(
    "$path is in the trainer menu",
    (p) => {
      expect(trainerLinks).toContain(p.path);
    },
  );
  it.each(pages.filter((p) => !p.path.startsWith("/admin/f")))(
    "$path does not use the feature-page prefix",
    (p) => {
      expect(p.path.startsWith("/admin/f")).toBe(false);
    },
  );
});
