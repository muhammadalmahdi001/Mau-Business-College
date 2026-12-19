import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyField, classifyModels } from "../src/lib/data-classification.js";

// Parse model/field names straight from schema.prisma (no Prisma client needed).
function parseSchema() {
  const src = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  const out: { name: string; fields: { name: string; kind: string }[] }[] = [];
  for (const m of src.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const fields = m[2]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("//") && !l.startsWith("@@"))
      .map((l) => l.split(/\s+/))
      .filter((p) => p.length >= 2)
      .map((p) => ({
        name: p[0],
        kind:
          /^[A-Z]/.test(p[1]) &&
          ![
            "String",
            "Int",
            "Float",
            "Boolean",
            "DateTime",
            "Json",
            "Decimal",
            "BigInt",
            "Bytes",
          ].includes(p[1].replace(/[?\[\]]/g, ""))
            ? "object"
            : "scalar",
      }));
    out.push({ name: m[1], fields });
  }
  return out;
}

test("PRV004/GOV004: every schema model is classified and credentials rank highest", () => {
  const models = parseSchema();
  assert.ok(models.length > 200);
  const classified = classifyModels(models);
  assert.equal(classified.length, models.length);
  const user = classified.find((m) => m.model === "User");
  assert.equal(user?.highestSensitivity, "credential");
});

test("GOV018: personal-data field names are never left as operational", () => {
  const personalish =
    /email|phone|fullname|address|birth|nationalid|passport|medical|licen[cs]e(number|documenturl)|useragent|ipaddr|nhif|nssf|bankaccount|password|hash/i;
  const leaks: string[] = [];
  for (const m of parseSchema())
    for (const f of m.fields)
      if (
        f.kind !== "object" &&
        personalish.test(f.name) &&
        classifyField(m.name, f.name) === "operational"
      )
        leaks.push(`${m.name}.${f.name}`);
  assert.deepEqual(leaks, []);
});

test("PRV004: specific fields", () => {
  assert.equal(classifyField("Trainer", "tvetaLicenceNumber"), "personal");
  assert.equal(classifyField("ExamSession", "userAgent"), "personal");
  assert.equal(classifyField("User", "passwordHash"), "credential");
  assert.equal(classifyField("Student", "dateOfBirth"), "sensitive_personal");
});
