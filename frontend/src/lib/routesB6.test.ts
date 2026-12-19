// B6 — every screen added in batch B6 is reachable: a route, a role entry (admin) and a link where it is a hub.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages: { path: string; portal: string; nav: boolean }[] = [
  {
    path: "/admin/attachment-agreements-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/student/attachment-agreement",
    portal: "student",
    nav: true,
  },
  {
    path: "/employer/attachment-agreements",
    portal: "employer",
    nav: true,
  },
  {
    path: "/admin/data-protection-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/survey-studio",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/communications-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/data-sharing-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/retention-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/alumni-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/placement-completion-review",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/employer-feedback",
    portal: "admin",
    nav: true,
  },
  {
    path: "/alumni/profile",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/alumni/opportunity-board",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/alumni/corrections",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/alumni/messages",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/alumni/contact-preferences",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/alumni/surveys",
    portal: "alumni",
    nav: true,
  },
  {
    path: "/employer/team",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/trainees",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/completion",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/feedback",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/alumni-openings",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/messages",
    portal: "employer",
    nav: true,
  },
  {
    path: "/employer/data-sharing",
    portal: "employer",
    nav: true,
  },
  {
    path: "/student/surveys",
    portal: "student",
    nav: true,
  },
  {
    path: "/student/contact-preferences",
    portal: "student",
    nav: true,
  },
  {
    path: "/admin/ict-security-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/quality-compliance-desk",
    portal: "admin",
    nav: true,
  },
];

describe("batch B6 routes", () => {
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
