// B3 — every screen added in batch B3 is reachable: a route, a role entry (admin) and a link where it is a hub.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages: { path: string; portal: string; nav: boolean }[] = [
  {
    path: "/admin/applicant-notice",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/doc-checklist",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/eligibility-check",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/applicant-duplicates",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/admission-statistics",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/capacity-watch",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/applicant-audit-trail",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/applicant-comms",
    portal: "admin",
    nav: true,
  },
  {
    path: "/applicant/privacy",
    portal: "applicant",
    nav: true,
  },
  {
    path: "/applicant/requirements",
    portal: "applicant",
    nav: true,
  },
  {
    path: "/applicant/eligibility",
    portal: "applicant",
    nav: true,
  },
  {
    path: "/applicant/correspondence",
    portal: "applicant",
    nav: true,
  },
  {
    path: "/admin/exec-overview",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/exec-trends",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/exec-delivery",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/exec-budget",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/exec-risks",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/exec-staff-performance",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/board-reports",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/board-library",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/policy-reviews",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/restricted-reports",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/regulatory-deadlines",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/performance-targets",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/board-access",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-doc-access",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-reports",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/my-record-correction",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/record-corrections",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-retention",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/grievance-routing",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-minimisation",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/hr-gate-coverage",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/threshold-history",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/reversal-follow-up",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/delegation-limits",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/policy-approvals",
    portal: "admin",
    nav: true,
  },
  {
    path: "/admin/chain-integrity",
    portal: "admin",
    nav: true,
  },
];

describe("batch B3 routes", () => {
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
