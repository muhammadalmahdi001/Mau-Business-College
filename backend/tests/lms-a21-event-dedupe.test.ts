import test from "node:test";
import assert from "node:assert/strict";
import { classifyInbound } from "../src/integration/ledger-rules.js";
import { handleSimulationCompleted } from "../src/integration/vbl-completion.js";

test("TST031: first delivery is new, an applied event is a duplicate, a failed or half-done one is retried", () => {
  assert.equal(classifyInbound(null), "new");
  assert.equal(classifyInbound(undefined), "new");
  assert.equal(classifyInbound({ status: "RECEIVED" }), "duplicate");
  assert.equal(classifyInbound({ status: "FAILED" }), "retry");
  assert.equal(classifyInbound({ status: "PROCESSING" }), "retry");
  assert.equal(classifyInbound({ status: "DEAD_LETTER" }), "retry");
});

test("TST031: a redelivered completion event is stored and announced once", async () => {
  const activities = new Map<string, any>();
  let notes = 0,
    audits = 0;
  const db: any = {
    student: { findUnique: async () => ({ id: "s1", userId: "u1" }) },
    virtualLabActivity: {
      findUnique: async ({ where }: any) => activities.get(where.sourceEventId) ?? null,
      upsert: async ({ where, create }: any) => {
        if (!activities.has(where.sourceEventId)) activities.set(where.sourceEventId, create);
        return activities.get(where.sourceEventId);
      },
    },
    auditLog: {
      create: async () => {
        audits++;
      },
    },
    notification: {
      create: async () => {
        notes++;
        return {};
      },
    },
  };
  const ev = { eventId: "dup-1", portalStudentId: "s1", unitId: "unit1", competenciesCompleted: 2 };
  for (let i = 0; i < 3; i++) await handleSimulationCompleted(db, ev);
  assert.equal(activities.size, 1);
  assert.equal(audits, 1);
  assert.equal(notes, 1);
});
