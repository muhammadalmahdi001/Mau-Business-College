import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTORS, boot, post, resolve, placeholders } from "../f5/support";
import { ALL_SPECS } from "../../src/backend/bff/f5/registry";
import { sampleIds } from "../../src/backend/bff/f5/lookups";
import { C } from "../../src/backend/runtime/collections";

/** These tasks refuse on plain sample data because they need the portfolio to be in a particular state. Here they run in that state, as the role that does the work. */
async function rig() {
  const app: any = await boot();
  const s = sampleIds({ actor: ACTORS.coordinator, app } as any);
  const state = (st: string) => {
    const p: any = app.store.get(C.portfolio, "P1");
    app.store.put(C.portfolio, "P1", { ...p, state: st });
  };
  const run = async (code: string, actor: any) => {
    const f = ALL_SPECS.find((x) => x.code === code)!;
    return post(
      app,
      `/f5/run/${code}`,
      { values: resolve(f.sample(s), placeholders(app, s.portfolio)) },
      actor,
    );
  };
  return { app, s, state, run };
}
test("POE-F9-ROLE-001: an assessor can request more evidence and return part of a portfolio only while it is under review, and refusals say why otherwise", async () => {
  const r = await rig();
  try {
    const early = await r.run("POE-SUB-013", ACTORS.assessor);
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /under review/);
    r.state("under_review");
    assert.equal((await r.run("POE-SUB-013", ACTORS.assessor)).status, 200);
    assert.equal((await r.run("POE-SUB-014", ACTORS.assessor)).status, 200);
    r.state("active");
    assert.equal((await r.run("POE-SUB-014", ACTORS.assessor)).status, 422);
  } finally {
    r.app.close();
  }
});
test("POE-F9-ROLE-002: only a verified portfolio can be closed, by the coordinator; a learner cannot", async () => {
  const r = await rig();
  try {
    assert.equal((await r.run("POE-CORE-018", ACTORS.coordinator)).status, 422);
    r.state("verified");
    assert.equal((await r.run("POE-CORE-018", ACTORS.coordinator)).status, 200);
    r.state("verified");
    const learner = await r.run("POE-CORE-018", ACTORS.learner);
    assert.ok([403, 404].includes(learner.status), `learner got ${learner.status}`);
  } finally {
    r.app.close();
  }
});
test("POE-F9-ROLE-003: authenticity checks are refused to people who are not assigned, and allowed once the assessor is assigned", async () => {
  const r = await rig();
  try {
    const outsider = await r.run("POE-QUAL-004", ACTORS.trainer);
    assert.equal(outsider.status, 403);
    r.state("under_review");
    const assign = await r.run("POE-ASSR-001", ACTORS.coordinator);
    assert.ok(assign.status < 400, JSON.stringify(assign.body).slice(0, 200));
    const assigned = await r.run("POE-QUAL-004", ACTORS.assessor);
    assert.ok(assigned.status < 400, JSON.stringify(assigned.body).slice(0, 200));
  } finally {
    r.app.close();
  }
});
