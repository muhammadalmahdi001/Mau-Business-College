// B9 — every screen added in batch B9 is routed, linked, and (admin) has a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import alumniLinks from "../pages/alumni/alumniLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";

const pages = [
  { path: "/student/requests", portal: "student" },
  { path: "/alumni/requests", portal: "alumni" },
  { path: "/trainer/notices", portal: "trainer" },
  { path: "/admin/service-requests", portal: "admin" },
  { path: "/admin/staff-notices", portal: "admin" },
  { path: "/admin/development-needs", portal: "admin" },
  { path: "/admin/career-desk", portal: "admin" },
  { path: "/admin/audit-desk", portal: "admin" },
  { path: "/admin/inspection-desk", portal: "admin" },
];
const links: Record<string, string> = {
  admin: adminLinks,
  student: studentLinks,
  alumni: alumniLinks,
  trainer: trainerLinks,
};

describe("B9 screens are reachable", () => {
  for (const p of pages) {
    it(p.path, () => {
      expect(app).toContain(`path="${p.path}"`);
      expect(links[p.portal]).toContain(`"${p.path}"`);
      if (p.portal === "admin") expect(roleAccess).toContain(`"${p.path}":`);
    });
  }
});
