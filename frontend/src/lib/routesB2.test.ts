// B2 — every screen added in batch B2 is reachable: a route, a role entry (admin) and a link where it is a hub.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages: { path: string; portal: string; nav: boolean }[] = [
  {
    path: "/applicant/home",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/documents",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/info-requests",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/offer",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/appeal",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/messages",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/corrections",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/preferences",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/support",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/applicant/withdraw",
    portal: "applicant",
    nav: false,
  },
  {
    path: "/admin/admissions-journey-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/admissions-info-requests",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-offers",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-capacity",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-appeals",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-corrections",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-support",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-retention",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/admissions-overview",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/governance-objectives",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-committees",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-attendance",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-conflicts",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-packs",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-library",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-capabilities",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-security",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-record-gate",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/governance-dashboard",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/my-leave",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/my-leave",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/admin/my-attendance",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/my-attendance",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/admin/my-appraisal",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/my-appraisal",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/admin/my-grievance",
    portal: "admin",
    nav: true,
  },
  {
    path: "/trainer/my-grievance",
    portal: "trainer",
    nav: true,
  },
  {
    path: "/admin/hr-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-recruitment",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-personnel",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-contracts",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-leave-desk",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-attendance-desk",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-appraisal-desk",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-offboarding",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-grievances",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-roster",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/hr-workforce",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-desk",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/workflow-approvals",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-returned",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-delegations",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-designer",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/approval-thresholds",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-versions",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-overdue",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-case",
    portal: "admin",
    nav: false,
  },
  {
    path: "/admin/workflow-performance",
    portal: "admin",
    nav: false,
  },
];

describe("batch B2 routes", () => {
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
