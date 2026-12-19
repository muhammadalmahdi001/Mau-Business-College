// B10 — every screen added in batch B10 is routed, linked, and (admin) has a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import alumniLinks from "../pages/alumni/alumniLinks.ts?raw";
import employerLinks from "../pages/employer/employerLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages = [
  { path: "/admin/service-assurance", portal: "admin" },
  { path: "/admin/identity-controls", portal: "admin" },
  { path: "/admin/assessment-evidence", portal: "admin" },
  { path: "/admin/career-appointments", portal: "admin" },
  { path: "/student/career-appointments", portal: "student" },
  { path: "/admin/department-desk", portal: "admin" },
  { path: "/admin/programme-desk", portal: "admin" },
  { path: "/admin/registry-control", portal: "admin" },
  { path: "/admin/data-governance-desk", portal: "admin" },
  { path: "/admin/platform-assurance", portal: "admin" },
  { path: "/student/data-responses", portal: "student" },
  { path: "/student/registration-slip", portal: "student" },
  { path: "/alumni/events-engagement", portal: "alumni" },
  { path: "/employer/desk", portal: "employer" },
  { path: "/trainer/desk", portal: "trainer" },
];
const links: Record<string, string> = {
  admin: adminLinks,
  student: studentLinks,
  alumni: alumniLinks,
  trainer: trainerLinks,
  employer: employerLinks,
};

describe("B10 and B12 screens are reachable", () => {
  for (const p of pages) {
    it(p.path, () => {
      expect(app).toContain(`path="${p.path}"`);
      expect(links[p.portal]).toContain(`"${p.path}"`);
      if (p.portal === "admin") expect(roleAccess).toContain(`"${p.path}":`);
    });
  }
});
