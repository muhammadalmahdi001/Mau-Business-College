import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { safeRegex } from "../../core/lib/text.mjs";
// JSON Schema (draft-07 subset) validator for API payload contracts, run against expected-valid/invalid documents.
const FORMAT = {
  email: (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),
  date: (s) =>
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s,
  uuid: (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
  uri: (s) => /^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s),
};
const typeOf = (v) =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
function check(s, v, path, errs, depth = 0) {
  if (depth > 20) return;
  const e = (m) => errs.push({ path, message: m });
  const t = typeOf(v);
  if (s.type) {
    const ok = [].concat(s.type).some((x) => x === t || (x === "number" && t === "integer"));
    if (!ok) {
      e(`expected ${[].concat(s.type).join("|")} but got ${t}`);
      return;
    }
  }
  if (s.enum && !s.enum.some((x) => JSON.stringify(x) === JSON.stringify(v)))
    e(`must be one of ${JSON.stringify(s.enum)}`);
  if ("const" in s && JSON.stringify(s.const) !== JSON.stringify(v))
    e(`must equal ${JSON.stringify(s.const)}`);
  if (typeof v === "string") {
    if (s.minLength !== undefined && [...v].length < s.minLength) e(`shorter than ${s.minLength}`);
    if (s.maxLength !== undefined && [...v].length > s.maxLength) e(`longer than ${s.maxLength}`);
    if (s.pattern && !safeRegex(s.pattern).test(v)) e(`does not match pattern ${s.pattern}`);
    if (s.format) {
      need(FORMAT[s.format], `unsupported format ${s.format}`);
      if (!FORMAT[s.format](v)) e(`not a valid ${s.format}`);
    }
  }
  if (typeof v === "number") {
    if (s.minimum !== undefined && v < s.minimum) e(`below minimum ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) e(`above maximum ${s.maximum}`);
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum)
      e(`must be > ${s.exclusiveMinimum}`);
    if (s.multipleOf && Math.abs(v / s.multipleOf - Math.round(v / s.multipleOf)) > 1e-9)
      e(`not a multiple of ${s.multipleOf}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) e(`fewer than ${s.minItems} items`);
    if (s.maxItems !== undefined && v.length > s.maxItems) e(`more than ${s.maxItems} items`);
    if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length)
      e("items must be unique");
    if (s.items) v.forEach((x, k) => check(s.items, x, `${path}[${k}]`, errs, depth + 1));
  }
  if (t === "object") {
    for (const r of s.required || [])
      if (!(r in v)) errs.push({ path: `${path}.${r}`, message: "required property missing" });
    for (const [k, sub] of Object.entries(s.properties || {}))
      if (k in v) check(sub, v[k], `${path}.${k}`, errs, depth + 1);
    if (s.additionalProperties === false)
      for (const k of Object.keys(v))
        if (!(k in (s.properties || {})))
          errs.push({ path: `${path}.${k}`, message: "additional property not allowed" });
        else if (s.additionalProperties && typeof s.additionalProperties === "object")
          for (const k of Object.keys(v))
            if (!(k in (s.properties || {})))
              check(s.additionalProperties, v[k], `${path}.${k}`, errs, depth + 1);
  }
}
export default svc({
  id: "SDL-106",
  lab: "SDLAB",
  title: "JSON Schema contract validator for API payloads",
  summary:
    "Validates documents against a learner-written JSON Schema (types, required, enum, ranges, patterns, formats, nested arrays/objects, additionalProperties) and reports every error with its JSON path, comparing the verdict with the expected outcome of each test document.",
  fields: [
    f("schema", "json", {
      type: "object",
      required: ["studentId", "email", "units"],
      additionalProperties: false,
      properties: {
        studentId: { type: "string", pattern: "^[A-Z]{3}[0-9]{4}$" },
        email: { type: "string", format: "email" },
        enrolled: { type: "string", format: "date" },
        units: {
          type: "array",
          minItems: 1,
          uniqueItems: true,
          items: {
            type: "object",
            required: ["code", "mark"],
            properties: {
              code: { type: "string" },
              mark: { type: "number", minimum: 0, maximum: 100 },
            },
          },
        },
      },
    }),
    f("documents", "json", [
      {
        name: "good",
        expectValid: true,
        data: {
          studentId: "ICT1234",
          email: "a@b.co",
          enrolled: "2026-01-12",
          units: [{ code: "NET", mark: 71 }],
        },
      },
      {
        name: "bad mark + extra field",
        expectValid: false,
        data: {
          studentId: "ICT1234",
          email: "a@b.co",
          units: [{ code: "NET", mark: 101 }],
          hack: 1,
        },
      },
      { name: "missing email", expectValid: false, data: { studentId: "ict12", units: [] } },
      {
        name: "wrongly-accepted test",
        expectValid: false,
        data: { studentId: "ICT1234", email: "a@b.co", units: [{ code: "NET", mark: 50 }] },
      },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.documents) && i.documents.length <= 100, "documents: array (<=100)");
    const res = i.documents.map((d) => {
        const errs = [];
        check(i.schema, d.data, "$", errs);
        const valid = errs.length === 0;
        return {
          name: d.name,
          valid,
          expectedValid: d.expectValid,
          contractMatchesExpectation: d.expectValid === undefined ? null : d.expectValid === valid,
          errors: errs.slice(0, 20),
        };
      }),
      bad = res.filter((r) => r.contractMatchesExpectation === false);
    return {
      results: res,
      summary: { total: res.length, matched: res.length - bad.length, mismatched: bad.length },
      diagnosis: bad.map(
        (b) =>
          `"${b.name}": schema ${b.valid ? "ACCEPTS" : "REJECTS"} a document you expected to be ${b.expectedValid ? "valid" : "invalid"}: ${b.valid ? "the schema is too loose" : "the schema is too strict or the test data is wrong"}`,
      ),
    };
  },
});
