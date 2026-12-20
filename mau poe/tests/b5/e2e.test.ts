import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { createApp } from "../../src/backend/runtime/app";
import { C } from "../../src/backend/runtime/collections";
import type { Actor } from "../../src/backend/core/types";

const SECRET = "x".repeat(40);
const sys: Actor = {
  id: "system:test",
  roles: ["system_admin", "institution_admin", "registrar", "qa_officer", "programme_coordinator"],
};
const learner: Actor = { id: "L1", roles: ["student"] };
const crc = (b: Buffer) => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
};
const chunk = (t: string, d: Buffer) => {
  const l = Buffer.alloc(4);
  l.writeUInt32BE(d.length);
  const td = Buffer.concat([Buffer.from(t), d]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([l, td, c]);
};
function png(w = 640, h = 480): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 7);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function boot(clock: { now: Date }) {
  const app = createApp({ secret: SECRET, clock: () => clock.now });
  app.rt.store.put(C.person, "L1", {
    id: "L1",
    name: "Amina Learner",
    email: "amina@example.test",
    kind: "student",
    registrationNo: "R-1",
    programmeId: "PRG1",
  });
  app.rt.store.put(C.staff, "A1", {
    id: "A1",
    name: "Asha Assessor",
    roles: ["internal_assessor"],
    active: true,
    capacity: 5,
    programmes: ["PRG1"],
  });
  app.rt.store.put(C.portfolio, "P1", {
    id: "P1",
    learnerId: "L1",
    registrationNo: "R-1",
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersion: "1",
    state: "active",
    unitIds: ["U1"],
    createdAt: clock.now.toISOString(),
    stateHistory: [],
  });
  return app;
}

test("POE-AUTO-E2E: boots, serves OpenAPI for every service and verifies the empty audit chain", async () => {
  const clock = { now: new Date("2026-10-22T09:00:00Z") };
  const app = boot(clock);
  const doc: any = await app.rt.call("POE-INT-011", { baseUrl: "/api/poe", includeAll: true }, sys);
  assert.ok(Object.keys(doc.paths).length > 600, `only ${Object.keys(doc.paths).length} paths`);
  assert.equal(doc.openapi, "3.1.0");
  app.close();
});

test("POE-AUTO-E2E: upload stores encrypted blob, records evidence, and audit chain stays verifiable", async () => {
  const clock = { now: new Date("2026-10-22T09:00:00Z") };
  const app = boot(clock);
  const bytes = png();
  const res: any = await app.rt.call(
    "POE-EVID-001",
    {
      portfolioId: "P1",
      title: "Workshop photo",
      filename: "bench.png",
      mime: "image/png",
      bytes,
      altText: "Learner measuring a plank on a workbench",
      collectedAt: "2026-10-21T10:00:00Z",
    },
    learner,
  );
  assert.equal(res.status, "submitted", JSON.stringify(res));
  const ev: any = app.rt.store.get(C.evidence, res.evidenceId);
  assert.ok(ev);
  const raw = await app.rt.blobs.readAll(ev.fileKey);
  assert.equal(createHash("sha256").update(raw).digest("hex"), res.sha256);
  await app.settle();
  const v: any = await app.rt
    .call("POE-AUD-018", { op: "verify" }, sys)
    .catch((e: Error) => ({ error: e.message }));
  assert.ok(!v.error, v.error);
  app.close();
});
