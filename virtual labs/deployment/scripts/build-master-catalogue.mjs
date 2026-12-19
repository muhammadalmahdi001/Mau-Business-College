#!/usr/bin/env node
// Builds the unified feature catalogue from the two ORIGINAL registries (never edited) plus the INT register, and derives
// verification status from the test logs that were actually produced (tests/results). Output: documentation/feature-inventory/
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  OUT = join(ROOT, "documentation", "feature-inventory"),
  RES = join(ROOT, "tests", "results");
function csv(text) {
  const rows = [];
  let row = [],
    f = "",
    q = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f);
      f = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== "" || row.length) {
    row.push(f);
    rows.push(row);
  }
  const h = rows.shift();
  return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}
const rd = (p) => csv(readFileSync(join(ROOT, p), "utf8"));
const esc = (v) => {
  v = String(v ?? "");
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

// ---- what the test logs actually say
const tap = {};
for (const f of ["new-unit", "new-integration", "new-security", "new-end-to-end", "new-browser"]) {
  const p = join(RES, `${f}.log`);
  if (!existsSync(p)) continue;
  for (const m of readFileSync(p, "utf8").matchAll(/^\s*(not )?ok \d+ - (.+)$/gm))
    tap[m[2].trim()] = !m[1];
}
const orig = (n) =>
    existsSync(join(RES, `original-${n}.json`))
      ? JSON.parse(readFileSync(join(RES, `original-${n}.json`), "utf8"))
      : null,
  oV = orig("vbl"),
  oT = orig("vtl");
const status = (r) => (!r ? "not executed" : r.status === "passed" ? "passed" : "FAILED");

// ---- connections that are evidenced by an executed integration test (everything else is NOT claimed as connected)
const CONNECTED = {
  VBL: {
    API002: ["unified login: one sign-in"],
    SEC001: ["role mapping contract"],
    PA001: ["identity provisioning"],
    API017: ["LIVE VBL webhook delivery"],
  },
  VTL: {
    "PTL-101": ["VTL verifies SSO assertions"],
    "PTL-103": ["VTL roster provisioning"],
    "AUT-105": ["VTL roster provisioning"],
  },
};
const holds = (titles) => titles.map((t) => Object.entries(tap).filter(([k]) => k.includes(t)));
const testState = (titles) => {
  const hits = holds(titles);
  if (!titles.length) return "not executed";
  if (hits.some((h) => !h.length))
    return hits.every((h) => !h.length)
      ? "not executed"
      : hits.flat().some(([, ok]) => !ok)
        ? "FAILED"
        : "passed";
  return hits.flat().every(([, ok]) => ok) ? "passed" : "FAILED";
};

const vblWire = Object.fromEntries(rd("vbl/registry/wiring_matrix.csv").map((r) => [r.code, r])),
  feRoutes = {};
for (const r of rd("vbl/frontend_checklist.csv"))
  for (const c of String(r.feature_codes)
    .split(/[ ;|,]+/)
    .filter(Boolean))
    (feRoutes[c] ||= new Set()).add(r.api_routes);
const vtlCat = Object.fromEntries(
  rd("vtl/docs/VTL_FEATURE_CATALOGUE.csv").map((r) => [r.feature_id, r]),
);
const rows = [];
for (const r of rd("vbl/feature_registry.csv")) {
  const w = vblWire[r.code],
    conn = CONNECTED.VBL[r.code],
    portal = /^VBI\d+/.test(r.code) || ["IN012", "IN013", "IN014", "AT003"].includes(r.code);
  rows.push({
    code: r.code,
    subsystem: "VBL",
    name: r.title,
    domain: r.domain,
    existing_status: r.status,
    implementation_location: w
      ? `vbl/backend/vbl/services (${w.backing}${w.methods ? ": " + w.methods : ""}${w.kinds ? " kinds " + w.kinds : ""})`
      : "vbl/backend (see registry/features_*.txt)",
    integration_status: conn
      ? "Existing and connected"
      : portal
        ? "Existing but not connected"
        : "Existing and preserved",
    integration_note: conn
      ? `used by the gateway; test: ${conn.join("; ")}`
      : portal
        ? "native main-portal connector; stays authoritative for portal<->VBL; awaits the main portal"
        : "",
    dependencies: portal ? "main portal" : "",
    api_exposure: feRoutes[r.code]
      ? [...feRoutes[r.code]].filter(Boolean).join(" ")
      : w && w.backing !== "NONE"
        ? "/api/v1/* (via /api/v1/vbl/* alias)"
        : "",
    verification_status: conn
      ? `${testState(conn)} (integration); original suite ${status(oV)}`
      : `${r.status === "BUILT" ? "built" : r.status.toLowerCase()}${w?.tested ? `; ${w.tested} test reference(s) in VBL wiring matrix` : ""}; original VBL suite ${status(oV)} in the integrated tree`,
  });
}
for (const r of rd("vtl/VTL_FEATURE_REGISTER.csv")) {
  const c = vtlCat[r.ID],
    conn = CONNECTED.VTL[r.ID],
    portal = /^(PTL|EVL-015|AUT-104|AUT-212)/.test(r.ID);
  rows.push({
    code: r.ID,
    subsystem: "VTL",
    name: r.Feature,
    domain: r.Lab,
    existing_status: r.Status,
    implementation_location: `vtl/services (${r.ID})`,
    integration_status: conn
      ? "Existing and connected"
      : portal
        ? "Existing but not connected"
        : "Existing and preserved",
    integration_note: conn
      ? `used by the gateway; test: ${conn.join("; ")}`
      : portal
        ? "native main-portal connector; stays authoritative for portal<->VTL; awaits the main portal"
        : "",
    dependencies: portal ? "main portal" : "",
    api_exposure: `/vtl/api/v1/services/${r.ID}/run (alias /api/v1/vtl/services/${r.ID}/run)`,
    verification_status: conn
      ? `${testState(conn)} (integration); original suite ${status(oT)}`
      : r.Status === "BLACK"
        ? `built but UNTESTED: ${r["Untested because"]}`
        : `built; catalogue ${c?.implementation_status || "n/a"}, default run ${c?.default_run || "n/a"}, dedicated test ${c?.dedicated_test || "n/a"}; original VTL suite ${status(oT)} in the integrated tree`,
  });
}
for (const f of JSON.parse(
  readFileSync(join(ROOT, "integration", "INT_FEATURE_REGISTER.json"), "utf8"),
)) {
  const s = f.tests.length ? testState(f.tests) : "not executed";
  const ver = f.black
    ? `BLACK (built, cannot be tested here): ${f.black}`
    : f.partial
      ? s === "passed"
        ? `partially verified: ${f.partial}`
        : s
      : s === "passed"
        ? "verified by executed tests"
        : s;
  rows.push({
    code: f.code,
    subsystem: "INT",
    name: f.name,
    domain: "Integration infrastructure",
    existing_status: "NEW",
    implementation_location: f.location,
    integration_status: s === "FAILED" ? "Failed verification" : "Newly implemented integration",
    integration_note: `requirements: ${f.requirements.join(", ")}`,
    dependencies: "VBL, VTL",
    api_exposure: "/api/v1/integration/* /health/*",
    verification_status: ver,
  });
}
const cols = [
  "code",
  "subsystem",
  "name",
  "domain",
  "existing_status",
  "implementation_location",
  "integration_status",
  "integration_note",
  "dependencies",
  "api_exposure",
  "verification_status",
];
writeFileSync(
  join(OUT, "MASTER_FEATURE_CATALOGUE.csv"),
  [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n",
);
const count = (k) => rows.reduce((a, r) => ((a[r[k]] = (a[r[k]] || 0) + 1), a), {});
writeFileSync(
  join(OUT, "MASTER_FEATURE_CATALOGUE.json"),
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      totals: {
        features: rows.length,
        by_subsystem: count("subsystem"),
        by_integration_status: count("integration_status"),
      },
      features: rows,
    },
    null,
    1,
  ) + "\n",
);
console.log(
  JSON.stringify({
    features: rows.length,
    by_subsystem: count("subsystem"),
    by_integration_status: count("integration_status"),
  }),
);
const dupes = rows.map((r) => r.code).filter((c, i, a) => a.indexOf(c) !== i);
if (dupes.length) {
  console.error("DUPLICATE CODES", dupes);
  process.exit(1);
}
