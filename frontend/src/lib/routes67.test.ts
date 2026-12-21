import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import { canAccessPath } from "./role-access";

describe("Virtual Technology Labs portal entry points", () => {
  it.each([
    ["/student/technology-labs", "StudentTechnologyLabs", studentLinks, "STUDENT"],
    ["/trainer/technology-labs", "TrainerTechnologyLabs", trainerLinks, "TRAINER"],
  ])("%s is routed and linked for its role", (path, page, links, role) => {
    expect(app).toContain(`path="${path}"`);
    expect(app).toContain(page);
    expect(links).toContain(path);
    expect(canAccessPath(role, path)).toBe(true);
  });
});
