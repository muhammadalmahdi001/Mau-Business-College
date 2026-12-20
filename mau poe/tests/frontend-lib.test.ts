import { test } from "node:test";
import assert from "node:assert/strict";
import { planChunks, chunksToSend } from "../src/frontend/lib/uploadPlanner";
import { call } from "./helpers";
test("FRONTEND: chunk plan matches server chunk-size expectations and resumes only missing chunks", () => {
  const plan = planChunks(250, 100);
  assert.deepEqual(
    plan.map((c) => c.bytes),
    [100, 100, 50],
  );
  let s = call("POE-EVID-038", { op: "start", uploadId: "u", totalBytes: 250, chunkSize: 100 });
  for (const c of plan.slice(0, 2))
    s = call("POE-EVID-038", {
      op: "chunk",
      session: s.session,
      index: c.index,
      bytes: c.bytes,
      hash: "h" + c.index,
    });
  assert.deepEqual(
    chunksToSend(plan, s.missing).map((c) => c.index),
    [2],
  );
});
