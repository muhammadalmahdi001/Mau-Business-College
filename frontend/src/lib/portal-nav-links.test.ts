import { describe, expect, it } from "vitest";
import { adminLinks } from "../pages/admin/adminLinks";
import { studentLinks } from "../pages/student/studentLinks";
import { trainerLinks } from "../pages/trainer/trainerLinks";
import { A18_LINKS } from "./a18-links";
import { groupNavLinks } from "./nav-groups";
import { portalNavLinks } from "./portal-nav-links";

const routes = (links: { to: string }[]) => [...new Set(links.map(({ to }) => to))].sort();

describe("portal navigation stays complete across pages", () => {
  it("keeps every admin route available from short page-specific menus", () => {
    const links = portalNavLinks("admin", [{ to: "/admin/dashboard", label: "Dashboard" }]);
    expect(routes(links)).toEqual(routes([...adminLinks, ...A18_LINKS]));
    expect(
      routes(groupNavLinks("admin", links).flatMap(({ links: grouped }) => grouped)),
    ).toEqual(routes(links));
    expect(
      groupNavLinks("admin", links)
        .find(({ key }) => key === "elearning")
        ?.links.map(({ to }) => to),
    ).toEqual(expect.arrayContaining(["/admin/live-control", "/admin/virtual-lab"]));
  });

  it("keeps every trainer and student route available across their portal pages", () => {
    for (const [portal, shared] of [
      ["trainer", trainerLinks],
      ["student", studentLinks],
    ] as const) {
      const links = portalNavLinks(portal, []);
      expect(routes(links)).toEqual(routes(shared));
      expect(routes(groupNavLinks(portal, links).flatMap(({ links: grouped }) => grouped))).toEqual(
        routes(shared),
      );
    }
  });

  it("keeps older page-specific routes in the canonical menus", () => {
    const admin = routes(portalNavLinks("admin", []));
    expect(admin).toEqual(
      expect.arrayContaining([
        "/admin/access-scope",
        "/admin/access-ops",
        "/admin/analytics-compare",
        "/admin/assignment-moderation",
        "/admin/attendance-ops",
        "/admin/audit-packs",
        "/admin/certificate-ops",
        "/admin/competency-map",
        "/admin/learning-paths",
        "/admin/courses",
        "/admin/insights",
        "/admin/settings",
        "/admin/enrolment-ops",
        "/admin/exam-ops",
        "/admin/regulatory-reports",
        "/admin/grade-ops",
        "/admin/institution-config",
        "/admin/virtual-lab",
        "/admin/registry-ops",
        "/admin/support-workflow",
        "/admin/examiner",
        "/admin/examiner-desk",
      ]),
    );

    const student = routes(portalNavLinks("student", []));
    expect(student).toEqual(
      expect.arrayContaining([
        "/student/privacy",
        "/student/library-guides",
        "/student/account",
        "/student/record",
        "/student/content-library",
        "/student/catalogue",
        "/student/course-registration",
        "/student/learning-analytics",
        "/student/hub",
        "/student/guides",
      ]),
    );
  });
});
