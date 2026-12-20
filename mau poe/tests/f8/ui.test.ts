import "./css-stub";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { enF8, swF8 } from "../../src/frontend/app/f8/strings";
import {
  AccommodationForm,
  ChecklistForm,
  ExportForm,
  SamplingForm,
  TemplateForm,
} from "../../src/frontend/app/f8/forms";
import { ROUTES, TITLES } from "../../src/frontend/app/f8/routes";
import {
  addChecklistItem,
  checkProgress,
  defaultEffective,
  effectiveToIso,
  groupChanges,
  liveScore,
  localProblems,
  moveItem,
  nextSteps,
  removeAt,
  replaceAt,
  showValue,
  whenLive,
} from "../../src/frontend/app/f8/logic";
import { STARTERS } from "../../src/backend/platform/settings/kinds";
import { NAV_F8 } from "../../src/backend/bff/f8-nav";
import { navFor } from "../../src/backend/bff/personas";

const dir = join(__dirname, "../../src/frontend/app/f8");
const sources = readdirSync(dir)
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => readFileSync(join(dir, f), "utf8"))
  .join("\n");

/* ------------------------------------------------------------------ words */

test("every static word the F8 screens use exists in English and Kiswahili", () => {
  const used = new Set([...sources.matchAll(/\bt\(\s*['"]([a-z0-9_.]+)['"]/g)].map((m) => m[1]));
  assert.ok(used.size > 150, `found ${used.size} keys`);
  for (const k of used) {
    assert.ok(k in enF8 || /^(pf|submit)\./.test(k), `English is missing ${k}`);
    assert.ok(k in swF8, `Kiswahili is missing ${k}`);
  }
});

test("every word built from a state name has an entry for each state", () => {
  const need: Record<string, string[]> = {
    "s8.status.": [
      "none",
      "draft",
      "submitted",
      "approved",
      "active",
      "superseded",
      "rejected",
      "withdrawn",
    ],
    "s8.event.": [
      "created",
      "edited",
      "submitted",
      "approved",
      "rejected",
      "withdrawn",
      "activated",
      "superseded",
      "rolled_back",
      "imported",
    ],
    "s8.dim.": ["authenticity", "validity", "currency", "sufficiency"],
    "s8.acc.kind.": [
      "extra_time",
      "alternative_format",
      "assistive_technology",
      "scribe",
      "rest_breaks",
      "language_support",
    ],
    "s8.acc.status.": ["pending", "approved", "declined", "cancelled"],
    "s8.exp.rcp.": ["external_verifier", "awarding_body", "learner", "internal_audit", "employer"],
    "s8.exp.part.": [
      "manifest",
      "decisions",
      "feedback",
      "evidence_index",
      "evidence_files",
      "audit_extract",
      "authenticity_statement",
    ],
    "s8.exp.hide.": ["learner_contact", "assessor_names", "internal_comments"],
    "s8.tpl.kind.": ["evidence", "reflection", "declaration", "statement", "checklist"],
    "s8.q.reason.": ["never_checked", "older_checklist", "failed"],
    "s8.p.dl.": ["pending", "delivered", "failed", "dead", "skipped"],
    "s8.dlg.": [
      "approve",
      "approve_help",
      "approve_go",
      "reject",
      "reject_help",
      "reject_go",
      "withdraw",
      "withdraw_help",
      "withdraw_go",
    ],
    "s8.p.key_": ["active", "expired", "revoked"],
    "s8.q.": ["yes", "no", "na"],
    "nav8.": ["settings", "quality", "accommodations", "acc_requests", "platform"],
  };
  for (const [prefix, names] of Object.entries(need))
    for (const n of names) {
      assert.ok(`${prefix}${n}` in enF8, `en ${prefix}${n}`);
      assert.ok(`${prefix}${n}` in swF8, `sw ${prefix}${n}`);
    }
});

test("English and Kiswahili have the same keys and the same {placeholders}", () => {
  assert.deepEqual(Object.keys(enF8).sort(), Object.keys(swF8).sort());
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join();
  for (const k of Object.keys(enF8) as Array<keyof typeof enF8>)
    assert.equal(ph(swF8[k]), ph(enF8[k]), `placeholders differ for ${k}`);
});

test("words are plain: no stray markup or leftover template syntax", () => {
  for (const [k, v] of [...Object.entries(enF8), ...Object.entries(swF8)]) {
    assert.doesNotMatch(v, /<[a-z]|\$\{|undefined|\[object/, k);
    assert.ok(v.trim() === v && v.length > 0, k);
  }
});

/* ------------------------------------------------------------------ routes and navigation */

test("each persona gets its F8 screens and every navigation entry has a route and a title", () => {
  const routesOf = (p: string) => (ROUTES[p] ?? []).map((r) => r.pattern);
  assert.deepEqual(routesOf("learner"), ["/requirements", "/accommodations"]);
  assert.ok(routesOf("admin").includes("/platform") && routesOf("admin").includes("/settings"));
  assert.ok(
    routesOf("coordinator").includes("/accommodation-requests") &&
      !routesOf("coordinator").includes("/platform"),
  );
  assert.deepEqual(routesOf("assessor"), ["/quality", "/quality/:id"]);
  for (const [persona, entries] of Object.entries(NAV_F8))
    for (const e of entries!) {
      assert.ok(routesOf(persona).includes(e.route), `${persona} ${e.route}`);
      assert.ok(e.route in TITLES, e.route);
      assert.ok(e.labelKey in enF8);
    }
  assert.ok(navFor("admin" as never).some((e: any) => e.id === "platform"));
  assert.ok(!navFor("learner" as never).some((e: any) => e.id === "platform"));
  const settings = ROUTES.admin.map((r) => r.pattern);
  assert.ok(
    settings.indexOf("/settings/version/:id") < settings.indexOf("/settings/:id"),
    "the specific route is tried before the general one",
  );
});

/* ------------------------------------------------------------------ pure logic */

test("next steps follow the state and the person's rights", () => {
  assert.deepEqual(nextSteps("draft", { canEdit: true, canSubmit: true, canWithdraw: true }), [
    "save",
    "check",
    "submit",
    "withdraw",
  ]);
  assert.deepEqual(nextSteps("submitted", { canApprove: true }), ["approve", "reject"]);
  assert.deepEqual(nextSteps("submitted", { canWithdraw: true }), ["withdraw"]);
  assert.deepEqual(nextSteps("active", { canEdit: true, canApprove: true }), []);
  assert.deepEqual(nextSteps("draft", {}), []);
});

test("go-live dates: empty means now, bad text is refused, local input round-trips", () => {
  assert.equal(effectiveToIso(""), undefined);
  assert.equal(effectiveToIso("   "), undefined);
  assert.equal(effectiveToIso("next week"), null);
  assert.match(effectiveToIso("2026-12-01T08:00")!, /^2026-12-01T/);
  assert.match(defaultEffective(new Date("2026-11-02T10:00:00"), 1), /^2026-11-03T08:00$/);
  const now = new Date("2026-11-02T08:00:00Z");
  assert.deepEqual(whenLive(null, now), { state: "none", days: 0 });
  assert.equal(whenLive("2026-11-02T08:00:30Z", now).state, "now");
  assert.deepEqual(whenLive("2026-11-05T08:00:00Z", now), { state: "later", days: 3 });
});

test("list editing helpers do not mutate and ignore impossible moves", () => {
  const a = [1, 2, 3];
  assert.deepEqual(moveItem(a, 0, 2), [2, 3, 1]);
  assert.deepEqual(moveItem(a, 2, 0), [3, 1, 2]);
  assert.equal(moveItem(a, 1, 1), a);
  assert.equal(moveItem(a, -1, 1), a);
  assert.equal(moveItem(a, 0, 9), a);
  assert.deepEqual(a, [1, 2, 3]);
  assert.deepEqual(removeAt(a, 1), [1, 3]);
  assert.deepEqual(replaceAt(a, 1, 9), [1, 9, 3]);
  const items = addChecklistItem(addChecklistItem([]));
  assert.equal(items.length, 2);
  assert.notEqual(items[0].id, items[1].id);
  assert.equal(items[0].mandatory, false);
});

test("local checks mirror the server's rules so obvious mistakes show before saving", () => {
  assert.deepEqual(localProblems("sampling_rule", STARTERS.sampling_rule), []);
  assert.ok(
    localProblems("sampling_rule", {
      ...STARTERS.sampling_rule,
      baseRatePct: 90,
      maxRatePct: 50,
    }).includes("baseAboveMax"),
  );
  assert.ok(
    localProblems("sampling_rule", { ...STARTERS.sampling_rule, baseRatePct: "x" }).includes(
      "baseRatePct",
    ),
  );
  assert.deepEqual(localProblems("evidence_checklist", STARTERS.evidence_checklist), []);
  assert.ok(
    localProblems("evidence_checklist", { ...STARTERS.evidence_checklist, items: [] }).includes(
      "noItems",
    ),
  );
  assert.ok(
    localProblems("evidence_checklist", {
      passMarkPct: 70,
      items: [
        { id: "a", text: " " },
        { id: "a", text: "x" },
      ],
    }).includes("duplicateIds"),
  );
  assert.deepEqual(localProblems("accommodations", STARTERS.accommodations), []);
  assert.ok(
    localProblems("accommodations", {
      options: [{ key: "a", label: "A", kind: "scribe", alteresStandard: true }],
    }).includes("alteresStandard"),
  );
  assert.ok(
    localProblems("accommodations", {
      options: [
        { key: "a", label: "A", kind: "extra_time", defaultExtraTimePct: 60, maxExtraTimePct: 50 },
      ],
    }).includes("defaultAboveMax"),
  );
  assert.deepEqual(localProblems("export_template", STARTERS.export_template), []);
  assert.ok(localProblems("export_template", { include: ["decisions"] }).includes("noManifest"));
  assert.deepEqual(localProblems("portfolio_template", STARTERS.portfolio_template), []);
  assert.ok(localProblems("portfolio_template", { sections: [] }).includes("noSections"));
});

test("comparison grouping and value display", () => {
  const g = groupChanges([
    { path: "a", before: 1, after: 2, type: "changed" },
    { path: "b", before: undefined, after: 1, type: "added" },
    { path: "c", before: 1, after: undefined, type: "removed" },
  ]);
  assert.deepEqual([g.changed.length, g.added.length, g.removed.length], [1, 1, 1]);
  assert.equal(showValue(undefined), "—");
  assert.equal(showValue(null), "null");
  assert.equal(showValue(false), "false");
  assert.equal(showValue("x"), "x");
  assert.ok(showValue({ k: "v".repeat(300) }).length <= 120);
});

test("a quality check needs every answer, a note for each no, and no n/a on mandatory questions; the live score matches the server rule", () => {
  const items = STARTERS.evidence_checklist.items as any[];
  const all = Object.fromEntries(items.map((i) => [i.id, "yes"]));
  assert.equal(checkProgress(items, {}, {}).canSave, false);
  assert.equal(checkProgress(items, all, {}).canSave, true);
  const withNo = { ...all, "cur-1": "no" };
  const p = checkProgress(items, withNo, {});
  assert.deepEqual(p.missingNotes, ["cur-1"]);
  assert.equal(p.canSave, false);
  assert.equal(checkProgress(items, withNo, { "cur-1": "old photo" }).canSave, true);
  assert.equal(checkProgress(items, { ...all, "auth-1": "na" }, {}).canSave, false);
  assert.deepEqual(liveScore(items, all, 70), { pct: 100, wouldPass: true });
  assert.deepEqual(liveScore(items, { ...all, "cur-1": "no", "suf-1": "no" }, 70), {
    pct: 60,
    wouldPass: false,
  });
  assert.equal(liveScore(items, { ...all, "auth-1": "no" }, 70).wouldPass, false);
  assert.deepEqual(liveScore(items, {}, 70), { pct: null, wouldPass: null });
});

/* ------------------------------------------------------------------ rendering */

const noop = () => undefined;
test("every kind of form renders its labels, its values and no stray text, in both read-write and read-only mode", () => {
  const cases: Array<[any, any, string[]]> = [
    [SamplingForm, STARTERS.sampling_rule, [enF8["s8.samp.base"], enF8["s8.samp.seed"]]],
    [
      ChecklistForm,
      STARTERS.evidence_checklist,
      [enF8["s8.chk.pass"], "The evidence is the learner&#x27;s own work.", enF8["s8.chk.add"]],
    ],
    [
      AccommodationForm,
      STARTERS.accommodations,
      [enF8["s8.acc.rule"], "Extra time for submission"],
    ],
    [ExportForm, STARTERS.export_template, [enF8["s8.exp.include"], "External verifier pack"]],
    [
      TemplateForm,
      STARTERS.portfolio_template,
      [enF8["s8.tpl.sections"], "Evidence of competence"],
    ],
  ];
  for (const [Form, content, expect] of cases)
    for (const disabled of [false, true]) {
      const html = renderToStaticMarkup(h(Form, { content, onChange: noop, disabled }));
      for (const e of expect) {
        if (disabled && /^(Add|Move)/.test(e)) continue;
        assert.ok(
          html.includes(e),
          `${Form.name} (${disabled ? "read-only" : "editable"}) shows "${e}"`,
        );
      }
      assert.doesNotMatch(html, /undefined|\[object|NaN/, Form.name);
      if (disabled)
        assert.doesNotMatch(
          html,
          new RegExp(enF8["s8.remove"]),
          `${Form.name} offers no remove button when read-only`,
        );
    }
});

test("the checklist form shows one block per question with move and remove only while editable", () => {
  const editable = renderToStaticMarkup(
    h(ChecklistForm, { content: STARTERS.evidence_checklist, onChange: noop }),
  );
  assert.equal((editable.match(/class="f8-item"/g) ?? []).length, 4);
  assert.equal((editable.match(new RegExp(`>${enF8["s8.remove"]}<`, "g")) ?? []).length, 4);
  assert.equal(
    (editable.match(/disabled/g) ?? []).length >= 2,
    true,
    "first cannot move up, last cannot move down",
  );
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(ChecklistForm, { content: STARTERS.evidence_checklist, onChange: noop, disabled: true }),
    ),
    /f8-item__actions/,
  );
});

test("the accommodation form warns when an option would change the standard", () => {
  const bad = {
    options: [
      {
        key: "easy",
        label: "Easier",
        kind: "scribe",
        requiresApproval: true,
        alteresStandard: true,
      },
    ],
  };
  assert.match(
    renderToStaticMarkup(h(AccommodationForm, { content: bad, onChange: noop })),
    /can never change the competency standard/,
  );
  assert.doesNotMatch(
    renderToStaticMarkup(
      h(AccommodationForm, { content: STARTERS.accommodations, onChange: noop }),
    ),
    /can never change the competency standard\./,
  );
});

test("the export form always keeps the manifest ticked and locked", () => {
  const html = renderToStaticMarkup(
    h(ExportForm, { content: { ...STARTERS.export_template, include: [] }, onChange: noop }),
  );
  const i = html.indexOf(enF8["s8.exp.part.manifest"]);
  assert.ok(i > 0);
  assert.match(html.slice(Math.max(0, i - 600), i), /disabled/);
});

test("the requirements view shows each section, what is left and what the assessor checks", async () => {
  const { RequirementsView } = await import("../../src/frontend/app/f8/RequirementsPage");
  const r = {
    portfolioId: "P1",
    hasTemplate: true,
    template: { name: "Carpentry", version: 2 },
    requiredLeft: 1,
    sections: [
      {
        id: "a",
        title: "Practical work",
        kind: "evidence",
        required: true,
        items: 1,
        satisfied: false,
        why: "needs at least 2 items",
      },
      {
        id: "b",
        title: "Reflection",
        kind: "reflection",
        required: false,
        items: 1,
        satisfied: true,
      },
      { id: "c", title: "Statement", kind: "statement", required: true, items: 0, satisfied: null },
    ],
  };
  const html = renderToStaticMarkup(h(RequirementsView, { r }));
  for (const x of [
    "Practical work",
    "needs at least 2 items",
    "1 required sections still to do",
    "Carpentry, version 2",
    "Checked by your assessor",
    "Optional",
    "1 of 2 sections done",
  ])
    assert.ok(html.includes(x), x);
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
  assert.ok(
    renderToStaticMarkup(
      h(RequirementsView, { r: { ...r, hasTemplate: false, template: null, sections: [] } }),
    ).includes("No special requirements"),
  );
});
