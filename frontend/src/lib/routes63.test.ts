// A63 — every screen added in batch 63 is reachable: a route, a navigation link and (for admin pages) a role entry.
import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { checkFlow } from "../components/portal/sup63/Content";
import { MONITORS, P } from "../components/portal/perf63/perfRoutes";

const admin = [
  "reliability-desk",
  "accessibility-desk",
  "onboarding-desk",
  "integrity-desk",
  "support-desk",
  "gamification-desk",
  "ai-trust-desk",
  "search-desk",
  "live-control",
];
const trainer = [
  "accessibility-desk",
  "onboarding-desk",
  "honest-assessment",
  "gamification-desk",
  "ai-trust-desk",
  "search-desk",
  "live-control",
];
const student = [
  "accessibility-desk",
  "onboarding-desk",
  "integrity-desk",
  "gamification-desk",
  "ai-trust-desk",
  "search-desk",
];

describe("batch 63 routes", () => {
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

describe("batch 63 logic", () => {
  it("builds the removal path of an alert rule", () => {
    expect(MONITORS.latency.removeRule("r1")).toBe("/registry-perf39/latency/rules/r1/remove");
    expect(P.chunk("u9")).toBe("/registry-perf39/uploads/u9/chunk");
  });
  it("accepts a complete guided fix and refuses a broken one", () => {
    const ok = [
      {
        id: "start",
        type: "question" as const,
        text: "Can you sign in?",
        options: [
          { label: "Yes", next: "done" },
          { label: "No", next: "help" },
        ],
      },
      { id: "done", type: "answer" as const, text: "Good.", options: [] },
      { id: "help", type: "escalate" as const, text: "We will help.", options: [] },
    ];
    expect(checkFlow(ok, "start")).toBe("");
    expect(
      checkFlow(
        [
          { ...ok[0], options: [{ label: "Yes", next: "nowhere" }, ok[0].options[1]] },
          ok[1],
          ok[2],
        ],
        "start",
      ),
    ).toContain("does not exist");
    expect(checkFlow(ok, "missing")).toContain("first");
  });
});
