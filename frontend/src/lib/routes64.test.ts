// A64 — every screen added in batch 64 is reachable (route, link, role entry), every route table points at the real mount, and the shared helpers behave.
import { describe, expect, it, vi } from "vitest";
import app from "../App.tsx?raw";
import adminLinks from "../pages/admin/adminLinks.ts?raw";
import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";
import studentLinks from "../pages/student/studentLinks.ts?raw";
import roleAccess from "./role-access.ts?raw";
import { A } from "../components/portal/asn64/asnRoutes";
import { M43 } from "../components/portal/mob64/mob43Routes";
import { M44 } from "../components/portal/mob64/mob44Routes";
import { V } from "../components/portal/vbl64/vblRoutes";
import { F } from "../components/portal/fil64/filRoutes";
import { Q } from "../components/portal/qa64/qaRoutes";
import { E } from "../components/portal/enr64/enrRoutes";
import { P } from "../components/portal/apl64/aplRoutes";
import { G } from "../components/portal/grd64/grdRoutes";
import { T } from "../components/portal/att64/attRoutes";
import { C } from "../components/portal/crt64/crtRoutes";
import { S } from "../components/portal/skl64/sklRoutes";
import { X } from "../components/portal/exm64/exmRoutes";
import { K } from "../components/portal/cmp64/cmpRoutes";
import { M } from "../components/portal/sim64/simRoutes";
import { L } from "../components/portal/liv64/livRoutes";
import { mmss } from "../components/portal/asn64/asnShared";
import {
  sizeText,
  readOutbox,
  queueProgress,
  writeOutbox,
} from "../components/portal/mob64/mobShared";
import { kb } from "../components/portal/fil64/filShared";
import { KIND_SPECS, humanise, kindLabel } from "../components/portal/qa64/qaShared";
import { pct } from "../components/portal/grd64/grdShared";

const admin = [
  "assignments-desk",
  "mobile-ops",
  "business-lab",
  "files-library",
  "qa-peer-review",
  "enrolment-desk",
  "appeals-office",
  "grading-office",
  "attendance-office",
  "certificate-office",
  "skills-practice",
  "exam-security-desk",
  "competency-curriculum",
  "live-class-tools",
  "simulation-labs",
];
const trainer = [
  "assignments-desk",
  "mobile-tools",
  "business-lab",
  "files-library",
  "qa-peer-review",
  "appeals-help",
  "grading-tools",
  "attendance-tools",
  "certificate-tools",
  "skills-practice",
  "exam-day-tools",
  "competency-curriculum",
  "live-class-tools",
  "simulation-labs",
];
const student = [
  "coursework-desk",
  "mobile-desk",
  "business-lab",
  "files-library",
  "enrolment-desk",
  "appeals-help",
  "special-consideration",
  "my-attendance",
  "my-certificates",
  "skills-practice",
  "my-competence",
  "live-class-help",
  "simulation-labs",
];

describe("batch 64 routes", () => {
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

type Table = Record<string, string | ((...a: string[]) => string)>;
const tables: [string, Table, string][] = [
  ["assignments", A, "/registry-assignments"],
  ["mobile 43", M43, "/registry-mob43"],
  ["mobile 44", M44, "/registry-mob44"],
  ["business lab", V, "/integration/v1"],
  ["files", F, "/registry-fil38"],
  ["quality", Q, "/registry-qa"],
  ["enrolment", E, "/enrolment-ops"],
  ["appeals", P, "/registry-apl40"],
  ["grades", G, "/grade-ops"],
  ["attendance", T, "/attendance-ops"],
  ["certificates", C, "/certificate-ops"],
  ["skills", S, "/registry-skl42"],
  ["exams", X, "/exam-ops"],
  ["curriculum", K, "/registry-cmp38"],
  ["simulation", M, "/registry-sim37"],
  ["live", L, "/live-ops"],
];

describe("batch 64 route tables", () => {
  it.each(tables)(
    "%s: every entry is a complete path under its real mount",
    (_name, table, mount) => {
      const values = Object.values(table);
      expect(values.length).toBeGreaterThan(10);
      for (const v of values) {
        const path = typeof v === "function" ? v("x1", "x2", "x3") : v;
        expect(path.startsWith(`${mount}/`)).toBe(true);
        expect(path).not.toContain("undefined");
        expect(path).not.toContain("${");
        expect(path).not.toContain(":");
      }
    },
  );
  it("fills in ids where the router has path parameters", () => {
    expect(A.getAssignmentsObjectives("a1")).toBe(
      "/registry-assignments/assignments/a1/objectives",
    );
    expect(M43.putUploadsChunks("u9", "3")).toBe("/registry-mob43/uploads/u9/chunks/3");
    expect(V.getLookupsUnitsByUnitid("u7")).toBe("/integration/v1/lookups/units/u7");
    expect(E.postStatus("e5")).toBe("/enrolment-ops/status/e5");
    expect(G.getReconcileAssessment("s2")).toBe("/grade-ops/reconcile/assessment/s2");
    expect(L.deleteHands("s1", "u1")).toBe("/live-ops/s1/hands/u1");
  });
});

describe("batch 64 helpers", () => {
  it("shows recording lengths as minutes and seconds", () => {
    expect(mmss(0)).toBe("0:00");
    expect(mmss(65)).toBe("1:05");
    expect(mmss("125.4")).toBe("2:05");
    expect(mmss(-3)).toBe("0:00");
    expect(mmss(undefined)).toBe("0:00");
  });
  it("writes file sizes in plain words", () => {
    expect(sizeText(500)).toBe("500 bytes");
    expect(sizeText(2048)).toBe("2 KB");
    expect(sizeText(5 * 1_048_576)).toBe("5.0 MB");
    expect(kb(1_572_864)).toBe("1.5 MB");
  });
  it("keeps queued offline progress on this device until it is sent", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    writeOutbox([]);
    queueProgress("lesson-1", "lesson_progress", 40);
    queueProgress("lesson-2", "lesson_complete");
    const ev = readOutbox();
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ lessonId: "lesson-1", kind: "lesson_progress", percent: 40 });
    expect(ev[1].percent).toBeUndefined();
    expect(new Set(ev.map((e) => e.opId)).size).toBe(2);
    writeOutbox([]);
    expect(readOutbox()).toEqual([]);
    vi.unstubAllGlobals();
  });
  it("describes each review kind with a five-point checklist", () => {
    for (const spec of Object.values(KIND_SPECS)) {
      expect(spec.checklist).toHaveLength(5);
      expect(spec.subjectTypes.length).toBeGreaterThan(0);
      expect(spec.dueDays).toBeGreaterThan(0);
    }
    expect(kindLabel("moderation")).toBe("Marking-guide moderation");
    expect(kindLabel("some_new_kind")).toBe("Some new kind");
    expect(humanise("covers_all_outcomes")).toBe("Covers all outcomes");
  });
  it("rounds percentages for display", () => {
    expect(pct(81.6)).toBe("82%");
    expect(pct("x")).toBe("0%");
  });
});
