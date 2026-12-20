import "./css-stub";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  cleanValues,
  emptyRow,
  emptyValue,
  optionsOf,
  visibleOptions,
  FieldInput,
} from "../../src/frontend/app/f5/FieldInput";
import { ResultPanel } from "../../src/frontend/app/f5/FeatureCard";
import { ROUTES, TITLES } from "../../src/frontend/app/f5/routes";
import { enF5, swF5 } from "../../src/frontend/app/f5/strings";
import type { FieldModel, Opt } from "../../src/frontend/app/f5/models";

const lookups: Record<string, Opt[]> = {
  criterion: [
    { value: "K1", label: "U-1 1.1 Measures", scope: "U1" },
    { value: "K2", label: "U-1 1.2 Marks", scope: "U1" },
    { value: "K3", label: "U-2 2.1 Cuts", scope: "U2" },
  ],
  portfolio: [{ value: "P1", label: "Amina · P1" }],
};
const criteria: FieldModel = {
  id: "criterionIds",
  label: "Criteria",
  kind: "select",
  multi: true,
  options: { lookup: "criterion" },
  dependsOn: "unitId",
};

test("criteria are narrowed to the unit that was chosen, and all show while none is chosen", () => {
  assert.equal(visibleOptions(criteria, lookups, {}).length, 3);
  assert.deepEqual(
    visibleOptions(criteria, lookups, { unitId: "U1" }).map((o) => o.value),
    ["K1", "K2"],
  );
  assert.deepEqual(
    visibleOptions(criteria, lookups, { unitId: "U2" }).map((o) => o.value),
    ["K3"],
  );
  assert.equal(
    visibleOptions(criteria, lookups, { unitId: "U9" }).length,
    3,
    "an unknown unit never leaves an empty list",
  );
});

test("a field inside a row narrows by the outer form when its own row does not hold the value", () => {
  const inner: FieldModel = {
    id: "criterionId",
    label: "Criterion",
    kind: "select",
    options: { lookup: "criterion" },
    dependsOn: "unitId",
  };
  assert.deepEqual(
    visibleOptions(inner, lookups, {}, { unitId: "U2" }).map((o) => o.value),
    ["K3"],
  );
});

test("fixed choices and server lists both resolve", () => {
  const fixed: FieldModel = {
    id: "x",
    label: "X",
    kind: "select",
    options: [{ value: "a", label: "A" }],
  };
  assert.deepEqual(optionsOf(fixed, lookups), [{ value: "a", label: "A" }]);
  assert.equal(
    optionsOf({ id: "p", label: "P", kind: "select", options: { lookup: "portfolio" } }, lookups)
      .length,
    1,
  );
  assert.deepEqual(
    optionsOf({ id: "q", label: "Q", kind: "select", options: { lookup: "missing" } }, lookups),
    [],
  );
});

test("empty values match the control: ticks are false, lists are empty, initial values win", () => {
  assert.equal(emptyValue({ id: "a", label: "A", kind: "bool" }), false);
  assert.deepEqual(emptyValue({ id: "a", label: "A", kind: "rows" }), []);
  assert.deepEqual(emptyValue({ id: "a", label: "A", kind: "select", multi: true }), []);
  assert.equal(emptyValue({ id: "a", label: "A", kind: "text", initial: "Q1" }), "Q1");
  assert.deepEqual(
    emptyRow([
      { id: "a", label: "A", kind: "text" },
      { id: "b", label: "B", kind: "bool" },
    ]),
    { a: "", b: false },
  );
});

test("what is sent leaves out empty answers, turns numbers into numbers and keeps ticks", () => {
  const fields: FieldModel[] = [
    { id: "a", label: "A", kind: "text" },
    { id: "n", label: "N", kind: "number" },
    { id: "o", label: "O", kind: "text" },
    { id: "b", label: "B", kind: "bool" },
    { id: "m", label: "M", kind: "select", multi: true },
    {
      id: "r",
      label: "R",
      kind: "rows",
      fields: [
        { id: "x", label: "X", kind: "text" },
        { id: "y", label: "Y", kind: "text" },
      ],
    },
  ];
  const out = cleanValues(fields, {
    a: "hello",
    n: "12.5",
    o: "",
    b: true,
    m: [],
    r: [
      { x: "one", y: "" },
      { x: "", y: "" },
    ],
  });
  assert.deepEqual(out, { a: "hello", n: 12.5, b: true, r: [{ x: "one" }, {}] });
});

test("every kind of field renders with its label and a way to answer", () => {
  const kinds: FieldModel[] = [
    { id: "t", label: "Short text", kind: "text", required: true },
    { id: "l", label: "Long text", kind: "longtext" },
    { id: "n", label: "A number", kind: "number", min: 1, max: 5 },
    { id: "d", label: "A date", kind: "date" },
    { id: "dt", label: "A date and time", kind: "datetime" },
    { id: "b", label: "A tick", kind: "bool" },
    { id: "li", label: "A list", kind: "lines" },
    { id: "s", label: "A choice", kind: "select", options: [{ value: "a", label: "Alpha" }] },
    {
      id: "ms",
      label: "Many choices",
      kind: "select",
      multi: true,
      options: [
        { value: "a", label: "Alpha" },
        { value: "b", label: "Beta" },
      ],
    },
    { id: "r", label: "A table", kind: "rows", fields: [{ id: "x", label: "Cell", kind: "text" }] },
  ];
  for (const field of kinds) {
    const html = renderToStaticMarkup(
      h(FieldInput, {
        field,
        value: emptyValue(field),
        onChange: () => undefined,
        lookups,
        siblings: {},
        idPrefix: "test",
      }),
    );
    assert.ok(html.includes(field.label), `${field.kind} shows its label`);
    assert.doesNotMatch(html, /undefined|\[object/, `${field.kind} has no stray text`);
  }
});

test("a drop-down with nothing to choose from says so instead of staying silent", () => {
  const field: FieldModel = {
    id: "p",
    label: "Portfolio",
    kind: "select",
    required: true,
    options: { lookup: "portfolio" },
  };
  const html = renderToStaticMarkup(
    h(FieldInput, {
      field,
      value: "",
      onChange: () => undefined,
      lookups: {},
      siblings: {},
      idPrefix: "x",
    }),
  );
  assert.match(html, /nothing to choose from/i);
});

test("a table of rows shows each row with a remove button and an add button", () => {
  const field: FieldModel = {
    id: "r",
    label: "Judgements",
    kind: "rows",
    fields: [{ id: "x", label: "Why", kind: "text" }],
  };
  const html = renderToStaticMarkup(
    h(FieldInput, {
      field,
      value: [{ x: "a" }, { x: "b" }],
      onChange: () => undefined,
      lookups,
      siblings: {},
      idPrefix: "x",
    }),
  );
  assert.equal((html.match(/Remove/g) ?? []).length, 2);
  assert.match(html, /Row 1/);
  assert.match(html, /Row 2/);
  assert.match(html, /Add another row/);
});

test("the answer panel shows the headline, the facts, the lists and where it was saved", () => {
  const html = renderToStaticMarkup(
    h(ResultPanel, {
      result: {
        code: "POE-X-001",
        title: "T",
        summary: {
          headline: "Some things need fixing.",
          tone: "warning",
          facts: [["Words", "12"]],
          lists: [{ title: "To fix", items: ["Name the unit", "Add a date"] }],
        },
        run: { id: "RUN-7", at: "2026-01-01T00:00:00Z", tone: "warning", headline: "x" },
      },
    }),
  );
  assert.match(html, /Some things need fixing\./);
  assert.match(html, /Words/);
  assert.match(html, /Name the unit/);
  assert.match(html, /RUN-7/);
  assert.match(html, /aria-live="polite"/);
});

test("every role has the hub and the screen routes, and the hub has a title", () => {
  for (const persona of ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"]) {
    const patterns = (ROUTES[persona] ?? []).map((r) => r.pattern);
    assert.deepEqual(patterns, ["/work", "/work/:screen", "/work/:screen/:feature"], persona);
  }
  assert.equal(TITLES["/work"], "f5.hub.title");
});

test("Kiswahili covers every English word of this batch, with the same placeholders", () => {
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
  for (const [k, v] of Object.entries(enF5)) {
    assert.ok(k in swF5, `${k} has no Kiswahili`);
    assert.equal(ph(swF5[k]), ph(v), `${k} placeholders differ`);
  }
  for (const k of Object.keys(swF5)) assert.ok(k in enF5, `${k} is not in English`);
});

test("task and tool addresses are readable and never carry an internal identifier", async () => {
  const { slugify, bySlug } = await import("../../src/frontend/app/f5/slug");
  assert.equal(slugify("Plan verification for a period"), "plan-verification-for-a-period");
  assert.doesNotMatch(slugify("Check & confirm POE-VER-003 now"), /[A-Z]/);
  assert.equal(
    bySlug([{ title: "Plan verification for a period" }], "plan-verification-for-a-period")?.title,
    "Plan verification for a period",
  );
});
