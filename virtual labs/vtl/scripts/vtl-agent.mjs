#!/usr/bin/env node
// Hardware-health collector: runs smartctl and edac-util on THIS machine and posts the readings to a VTL server (service ICTL-302, action ingest).
// Usage: VTL_URL=http://server:8080 VTL_USER=trainer1 VTL_PASS=... node scripts/vtl-agent.mjs [--host name] [--dry]
import { execFile } from "node:child_process";
import os from "node:os";
const run = (cmd, args) =>
  new Promise((ok) =>
    execFile(cmd, args, { timeout: 20000, maxBuffer: 4e6 }, (err, out) =>
      ok({ out: String(out || ""), err, code: err?.code }),
    ),
  );
const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i >= 0 ? process.argv[i + 1] : null;
  },
  dry = process.argv.includes("--dry"),
  host = arg("--host") || os.hostname().split(".")[0];
const scan = await run("smartctl", ["--scan"]);
if (scan.err && !scan.out) {
  console.error(
    "smartctl not available or no permission (needs root): " + (scan.err.message || scan.err),
  );
  process.exit(2);
}
const names = scan.out
    .split("\n")
    .map((l) => l.split(" ")[0])
    .filter((d) => d.startsWith("/dev/")),
  devices = [];
for (const d of names) {
  const r = await run("smartctl", ["-j", "-a", d]);
  if (r.out.trim().startsWith("{")) devices.push({ name: d, smart: r.out });
  else console.error(`skipping ${d}: no JSON output (exit ${r.code})`);
}
const edac = await run("edac-util", ["-v"]),
  ecc = edac.out.trim() ? edac.out : "",
  payload = { action: "ingest", host, devices, ecc, at: new Date().toISOString() };
if (dry) {
  console.log(JSON.stringify({ host, devices: devices.map((d) => d.name), ecc: !!ecc }, null, 2));
  process.exit(0);
}
const base = (process.env.VTL_URL || "").replace(/\/$/, "");
if (!base || !process.env.VTL_USER) {
  console.error("set VTL_URL, VTL_USER and VTL_PASS");
  process.exit(2);
}
const j = async (path, body, token) => {
  const r = await fetch(base + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${t.error || ""}`);
  return t;
};
try {
  const { token } = await j("/api/v1/auth/login", {
      username: process.env.VTL_USER,
      password: process.env.VTL_PASS,
    }),
    res = await j("/api/v1/services/ICTL-302/run", { input: payload }, token);
  const out = res.result || res;
  console.log(
    `${host}: ${out.overall} (lowest score ${out.lowestScore}); ${out.drives?.length ?? 0} drive(s) stored`,
  );
  process.exit(out.overall === "REPLACE NOW" ? 3 : out.overall === "WATCH" ? 1 : 0);
} catch (e) {
  console.error("upload failed: " + e.message);
  process.exit(2);
}
