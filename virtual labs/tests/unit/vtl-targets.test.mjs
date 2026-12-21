import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveVtlTarget, VTL_AREA_CODES } from "../../integration/gateway/public/vtl-targets.mjs";

test("VTL shortcut names resolve only to approved same-origin screens", () => {
  assert.equal(resolveVtlTarget("library"), "/vtl/learner/#/labs");
  assert.equal(resolveVtlTarget("ai-console"), "/vtl/ailab/ui/");
  assert.equal(resolveVtlTarget("network-projects"), "/vtl/netlab/ui/#/projects");
  assert.equal(resolveVtlTarget("trainer-learners"), "/vtl/netlab/ui/#/trainer/learners");
  assert.equal(resolveVtlTarget("terminal"), "/vtl/learner/#/terminal");
  assert.equal(VTL_AREA_CODES.length, 18);
  for (const code of VTL_AREA_CODES) {
    assert.equal(resolveVtlTarget(`lab:${code}`), `/vtl/learner/#/labs/${code}`);
  }
});

test("VTL shortcuts reject arbitrary paths and unknown developer codes", () => {
  for (const target of ["https://evil.test", "/vtl/learner/", "lab:LAB001", "lab:NET256", "lab:../../app", null]) {
    assert.equal(resolveVtlTarget(target), null, String(target));
  }
});
