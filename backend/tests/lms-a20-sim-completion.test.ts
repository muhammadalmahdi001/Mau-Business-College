import test from "node:test";
import assert from "node:assert/strict";
import { completionSummary, handleSimulationCompleted } from "../src/integration/vbl-completion.js";

function fakeDb(opts: { student?: any } = {}) {
  const activities = new Map<string, any>();
  const audits: any[] = [];
  const notes: any[] = [];
  const db: any = {
    student: {
      findUnique: async ({ where }: any) =>
        where.id === "s1" || where.studentNumber === "REG1"
          ? (opts.student ?? { id: "s1", userId: "u1" })
          : null,
    },
    virtualLabActivity: {
      findUnique: async ({ where }: any) => activities.get(where.sourceEventId) ?? null,
      upsert: async ({ where, create }: any) => {
        if (!activities.has(where.sourceEventId)) activities.set(where.sourceEventId, create);
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        audits.push(data);
      },
    },
    notification: {
      create: async ({ data }: any) => {
        notes.push(data);
        return {};
      },
    },
  };
  return { db, activities, audits, notes };
}

test("completion is stored as an activity, audited against the real student, and the student is told once", async () => {
  const f = fakeDb();
  const ev = { eventId: "e1", portalStudentId: "s1", unitId: "unit1", competenciesCompleted: 3 };
  await handleSimulationCompleted(f.db, ev);
  await handleSimulationCompleted(f.db, ev); // redelivery
  assert.equal(f.activities.size, 1);
  assert.equal(f.activities.get("e1").activityType, "simulation.completed");
  assert.equal(f.audits.length, 1);
  assert.equal(f.audits[0].entityId, "s1");
  assert.equal(f.notes.length, 1);
  assert.equal(f.notes[0].userId, "u1");
});
test("a registration number resolves the student", async () => {
  const f = fakeDb();
  await handleSimulationCompleted(f.db, {
    eventId: "e2",
    registrationNumber: "REG1",
    unitId: "unit1",
  });
  assert.equal(f.activities.size, 1);
});
test("an unknown student or missing unit fails so the event is retried, not silently dropped", async () => {
  const f = fakeDb();
  await assert.rejects(
    handleSimulationCompleted(f.db, { eventId: "e3", portalStudentId: "nobody", unitId: "u" }),
    /No matching student/,
  );
  await assert.rejects(
    handleSimulationCompleted(f.db, { eventId: "e4", portalStudentId: "s1" }),
    /missing unitId/,
  );
  assert.equal(f.audits.length, 0);
});
test("summary wording", () => {
  assert.equal(completionSummary(1), "Completed the practical component (1 competency).");
  assert.equal(completionSummary(4), "Completed the practical component (4 competencies).");
  assert.equal(completionSummary(), "Completed the practical component.");
});
