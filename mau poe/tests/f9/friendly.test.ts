import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubCodes, hasCode } from "../../src/frontend/b5/kit/friendly";
import { PANELS } from "../../src/frontend/b5/panels/specs/registry";

test("POE-F9-CODES-001: internal codes become task titles; unknown codes become a plain phrase; ordinary text is untouched", () => {
  const p = PANELS[0];
  assert.equal(scrubCodes(`see ${p.code} first`), `see ${p.title} first`);
  assert.equal(
    scrubCodes("POE-ZZZ-999 and FEAT-123 and TST-ABC-001"),
    "another task and another task and another task",
  );
  assert.equal(
    scrubCodes("Portfolio P1 was verified on 2026-11-18"),
    "Portfolio P1 was verified on 2026-11-18",
  );
  assert.equal(hasCode("no codes here"), false);
});
test("POE-F9-CODES-002: after scrubbing, a serialised result of every panel title and blurb carries no code", () => {
  for (const p of PANELS) {
    const s = scrubCodes(
      JSON.stringify({
        title: p.title,
        blurb: p.blurb,
        fields: p.fields.map((f) => [f.label, f.help]),
      }),
    );
    assert.ok(!hasCode(s), p.code);
  }
});

test("POE-F9-CODES-003: no tool has a junk title (a placeholder, a field name or a code), and titles match the official service names", async () => {
  const { createScratch } = await import("../../src/backend/runtime/scratch");
  const sc: any = await createScratch({ demo: false, start: new Date() });
  try {
    for (const p of PANELS) {
      assert.ok(!/[${}]/.test(p.title), `${p.code}: ${p.title}`);
      assert.ok(!/^POE-/.test(p.title), p.code);
      if (!/\s/.test(p.title.trim()))
        assert.ok(
          ["Backups", "Tags"].includes(p.title),
          `${p.code} has a one-word title "${p.title}"`,
        );
    }
    for (const c of ["POE-ID-001", "POE-INT-001", "POE-INT-004"])
      assert.equal(PANELS.find((p) => p.code === c)!.title, sc.app.rt.services[c].meta.name);
  } finally {
    sc.close();
  }
});
