import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TITLES_SW,
  SCREENS_SW,
  GROUPS_SW,
  swTask,
  swScreen,
  swGroup,
} from "../../src/frontend/app/i18n/sw-server";
import { ALL_SPECS } from "../../src/backend/bff/f5/registry";
import { SCREENS } from "../../src/backend/bff/f5/screens";

test("POE-F9-SW-001: every task title, screen and group the server sends has a Kiswahili form, and none is just the English copied", () => {
  for (const f of ALL_SPECS) {
    const k = f.code.replace("POE-", "");
    assert.ok(TITLES_SW[k], `${f.code} has no Kiswahili title`);
    assert.notEqual(TITLES_SW[k], f.title, `${f.code} is untranslated`);
  }
  for (const s of SCREENS as any[]) {
    assert.ok(SCREENS_SW[s.id], `screen ${s.id}`);
    for (const g of s.groups) assert.ok(GROUPS_SW[g.title], `group ${s.id}/${g.title}`);
  }
  assert.equal(Object.keys(TITLES_SW).length, ALL_SPECS.length, "no stray translations");
});
test("POE-F9-SW-002: the lookups give Kiswahili in Kiswahili, English in English, and the English text when a translation is missing", () => {
  assert.equal(swTask("sw", "POE-ASSR-009", "Accept evidence"), "Kubali ushahidi");
  assert.equal(swTask("en", "POE-ASSR-009", "Accept evidence"), "Accept evidence");
  assert.equal(swTask("sw", "POE-ZZZ-001", "Something new"), "Something new");
  assert.equal(swScreen("sw", "appeals", "Appeals support"), "Msaada wa rufaa");
  assert.equal(swGroup("sw", "Evidence review"), "Mapitio ya ushahidi");
  assert.equal(swGroup("sw", "A group added later"), "A group added later");
});
