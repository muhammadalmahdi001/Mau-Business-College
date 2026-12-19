#!/usr/bin/env node
// PRD-PRT-04 / INT-138: portal contract test kit. One command tells a portal developer, per contract, PASS or FAIL.
//   node tools/contract-kit/validate.mjs examples                      run every shipped example (valid ones must pass, invalid ones must be refused)
//   node tools/contract-kit/validate.mjs event <file.json> [--source portal] [--secret S --timestamp T --signature G]
//   node tools/contract-kit/validate.mjs assertion <token> --secret S   check a sign-in assertion exactly as the gateway does
// It uses the SAME schemas and authority matrix the gateway enforces (shared/schemas, integration/data-exchange). Rules that need the
// gateway's database (identity exists, assessor role, unit list) cannot be checked offline and are listed as "needs the gateway".
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "../../shared/utilities/schema.mjs";
import { envelope, data as dataSchemas, EVENT_TYPES } from "../../shared/schemas/definitions.mjs";
import { SOURCE_MATRIX } from "../../integration/data-exchange/exchange.mjs";
import { verifyBody } from "../../shared/utilities/sig.mjs";
import { verifyPortalAssertion } from "../../integration/portal/portal-sso.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const NEEDS_GATEWAY = [
  "identity exists and belongs to the same institution",
  "competency_decision assessor is an active assessor",
  "unit_ref is in the loaded unit list (when enabled)",
  "evidence version continuity and hash immutability",
  "replay (same signature seen twice)",
];

// offline version of the rules in checkRules() that need no database
export function statelessProblems(env) {
  const out = [],
    { type, source, data: d = {} } = env;
  if (SOURCE_MATRIX[source] && !SOURCE_MATRIX[source].includes(type))
    out.push(`source "${source}" is not an authority for ${type}`);
  if (type === "assessment.result") {
    if (d.official && source !== "portal")
      out.push("only the main portal may issue official results");
    if (!d.official && source === "portal") out.push("portal results must carry official=true");
    if (
      ["practice", "formative"].includes(d.result_kind) &&
      ["competent", "not_yet_competent"].includes(d.outcome)
    )
      out.push(`a ${d.result_kind} result cannot carry a competency outcome`);
    if (
      d.result_kind === "competency_decision" &&
      (!d.assessor_unified_id || !d.decided_at || !d.outcome)
    )
      out.push("a competency_decision needs assessor_unified_id, decided_at and outcome");
    if (
      d.result_kind === "competency_decision" &&
      d.assessor_unified_id &&
      d.assessor_unified_id === d.unified_id
    )
      out.push("a student cannot assess themselves");
    if (d.score !== undefined && d.max_score !== undefined && d.score > d.max_score)
      out.push("score exceeds max_score");
  }
  if (type === "timetable.event" && Date.parse(d.ends_at) <= Date.parse(d.starts_at))
    out.push("ends_at must be after starts_at");
  return out;
}

export function validateEvent(env, { source, signature } = {}) {
  const checks = [],
    add = (name, ok, detail) => checks.push({ name, ok, ...(detail ? { detail } : {}) });
  const e1 = check(envelope, env);
  add("envelope matches mau.event.envelope.v1", e1.ok, e1.errors.join("; "));
  if (EVENT_TYPES.includes(env?.type)) {
    const e2 = check(dataSchemas[env.type], env.data);
    add(`data matches mau.data.${env.type}.v1`, e2.ok, e2.errors.join("; "));
  } else add("event type is known", false, `unknown type "${env?.type}"`);
  if (source && env?.source !== source)
    add(
      "envelope source equals the authenticated source",
      false,
      `envelope says "${env?.source}", header says "${source}"`,
    );
  else if (source) add("envelope source equals the authenticated source", true);
  const sp = env && env.data ? statelessProblems(env) : [];
  add("source authority and offline business rules", sp.length === 0, sp.join("; "));
  if (signature) {
    const v = verifyBody(
      signature.secret,
      { timestamp: signature.timestamp, signature: signature.signature },
      signature.rawBody,
      { windowSec: signature.windowSec ?? 300 },
    );
    add("HMAC signature, timestamp window", v.ok, v.reason);
  }
  return { ok: checks.every((c) => c.ok), checks, needs_the_gateway: NEEDS_GATEWAY };
}

export function runExamples(dir = join(HERE, "examples")) {
  const results = [];
  for (const kind of ["valid", "invalid"]) {
    const d = join(dir, kind);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)
      .filter((x) => x.endsWith(".json"))
      .sort()) {
      const r = validateEvent(JSON.parse(readFileSync(join(d, f), "utf8"))),
        expected = kind === "valid";
      results.push({
        example: `${kind}/${f}`,
        expected: expected ? "accepted" : "refused",
        actual: r.ok ? "accepted" : "refused",
        pass: r.ok === expected,
        why: r.ok
          ? undefined
          : r.checks
              .filter((c) => !c.ok)
              .map((c) => c.detail || c.name)
              .join("; "),
      });
    }
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2),
    cmd = argv[0],
    flag = (n) => {
      const i = argv.indexOf(`--${n}`);
      return i >= 0 ? argv[i + 1] : undefined;
    };
  if (cmd === "examples") {
    const r = runExamples();
    for (const x of r)
      console.log(
        `${x.pass ? "PASS" : "FAIL"}  ${x.example}  (expected ${x.expected}, got ${x.actual})${x.why && !x.pass ? `  ${x.why}` : ""}`,
      );
    const bad = r.filter((x) => !x.pass).length;
    console.log(`\n${r.length - bad}/${r.length} examples behaved as the contract requires`);
    process.exit(bad ? 1 : 0);
  } else if (cmd === "event") {
    const raw = readFileSync(argv[1], "utf8"),
      r = validateEvent(JSON.parse(raw), {
        source: flag("source"),
        signature: flag("secret")
          ? {
              secret: flag("secret"),
              timestamp: flag("timestamp"),
              signature: flag("signature"),
              rawBody: raw,
            }
          : undefined,
      });
    for (const c of r.checks)
      console.log(
        `${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.detail && !c.ok ? `\n      ${c.detail}` : ""}`,
      );
    console.log(
      `\nNot checkable offline (the gateway checks these): ${r.needs_the_gateway.join("; ")}`,
    );
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === "assertion") {
    try {
      const c = verifyPortalAssertion(argv[1], flag("secret"));
      console.log(
        "PASS  assertion verifies",
        JSON.stringify({
          subject: c.portalStudentId || c.portalTrainerId,
          kind: c.portalStudentId ? "student" : "trainer",
          expires_at: new Date(c.expiresAt * 1000).toISOString(),
        }),
      );
    } catch (e) {
      console.log(`FAIL  ${e.message}`);
      process.exit(1);
    }
  } else {
    console.error(
      "usage: validate.mjs examples | event <file> [--source S --secret S --timestamp T --signature G] | assertion <token> --secret S",
    );
    process.exit(2);
  }
}
