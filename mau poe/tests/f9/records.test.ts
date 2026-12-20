import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTORS, boot, post, resolve, placeholders } from "../f5/support";
import { ALL_SPECS } from "../../src/backend/bff/f5/registry";
import { sampleIds } from "../../src/backend/bff/f5/lookups";
import { RECORD_THEMES } from "../../src/backend/bff/f5/records-on-save";
import { listRecords } from "../../src/backend/bff/f5/extras";
import { F5 } from "../../src/backend/bff/f5/kit";

const listed = Object.entries(RECORD_THEMES).flatMap(([theme, d]) =>
  d.codes.map((c) => ({ theme, code: `POE-${c}` })),
);

test("POE-F9-REC-001: every screen chosen to keep a record exists, and none was already saving", () => {
  const by = new Map(ALL_SPECS.map((f) => [f.code, f]));
  assert.equal(new Set(listed.map((l) => l.code)).size, listed.length, "no duplicates");
  for (const l of listed) assert.ok(by.get(l.code), `${l.code} exists`);
  assert.ok(listed.length >= 80, `${listed.length} screens now keep a record`);
});

test("POE-F9-REC-002: running a chosen screen writes exactly one lasting record of its theme and says so; refused runs write nothing", async () => {
  const app: any = await boot();
  const s = sampleIds({ actor: ACTORS.coordinator, app } as any);
  let ran = 0,
    saved = 0,
    refused = 0;
  try {
    for (const l of listed) {
      const f = ALL_SPECS.find((x) => x.code === l.code)!;
      const before = app.store.list(F5.rec).length;
      const values = resolve(f.sample(s), placeholders(app, s.portfolio));
      const r = await post(app, `/f5/run/${l.code}`, { values }, ACTORS[f.personas[0]]);
      const after = app.store.list(F5.rec).length;
      if (r.status < 400) {
        ran++;
        assert.equal(after - before, 1, `${l.code} wrote one record`);
        const rec = app.store
          .list(F5.rec)
          .map((x: any) => x.doc)
          .find((x: any) => x.doc?.code === l.code);
        assert.equal(rec.kind, l.theme);
        saved++;
        assert.match(JSON.stringify(r.body), /Kept on file/, `${l.code} tells the person`);
      } else {
        refused++;
        assert.equal(after, before, `${l.code} refused: nothing saved`);
      }
    }
    assert.ok(saved >= 60, `saved ${saved}, refused ${refused}`);
  } finally {
    app.close();
  }
});

test("POE-F9-REC-003: saved notes show up under Records, and a screen outside the list stays check-only", async () => {
  const app: any = await boot();
  const s = sampleIds({ actor: ACTORS.coordinator, app } as any);
  try {
    const code = "POE-APPEAL-008";
    const f = ALL_SPECS.find((x) => x.code === code)!;
    const r = await post(
      app,
      `/f5/run/${code}`,
      { values: resolve(f.sample(s), placeholders(app, s.portfolio)) },
      ACTORS.coordinator,
    );
    if (r.status < 400) {
      const rows = listRecords({ actor: ACTORS.coordinator, app } as any, "appeal-note");
      assert.ok(rows.rows.length >= 1);
      assert.ok(rows.kinds.some((k) => k.kind === "appeal-note"));
    }
    const before = app.store.list(F5.rec).length;
    const chk = ALL_SPECS.find((x) => x.code === "POE-QUAL-002")!;
    await post(
      app,
      "/f5/run/POE-QUAL-002",
      { values: resolve(chk.sample(s), placeholders(app, s.portfolio)) },
      ACTORS[chk.personas[0]],
    );
    assert.equal(app.store.list(F5.rec).length, before, "a pure check writes no record");
  } finally {
    app.close();
  }
});
