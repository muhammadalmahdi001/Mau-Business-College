// Runs: original VBL + VTL suites, new unit + integration + security suites. Writes tests/results/summary.json.
// Anything that cannot run here is reported as "not_executed" with the reason, never as passed.
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."),
  OUT = join(ROOT, "tests", "results");
mkdirSync(OUT, { recursive: true });
const skipOriginal = process.argv.includes("--skip-original");
const node = (args, name) => {
  const t0 = Date.now(),
    r = spawnSync(process.execPath, args, {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      timeout: 1200000,
      env: { ...process.env, MAU_LOG_QUIET: "1" },
    });
  const out = (r.stdout || "") + (r.stderr || "");
  writeFileSync(join(OUT, `${name}.log`), out);
  const g = (k) => +(new RegExp(`# ${k} (\\d+)`).exec(out)?.[1] ?? 0);
  return {
    suite: name,
    executed: true,
    exit_code: r.status,
    tests: g("tests"),
    passed: g("pass"),
    failed: g("fail"),
    skipped: g("skipped"),
    status: r.status === 0 && g("fail") === 0 ? "passed" : "failed",
    seconds: Math.round((Date.now() - t0) / 1000),
  };
};
const files = (d) =>
  existsSync(join(ROOT, d))
    ? readdirSync(join(ROOT, d))
        .filter((f) => f.endsWith(".test.mjs"))
        .map((f) => join(d, f))
    : [];
const summary = {
  generated_at: new Date().toISOString(),
  node: process.version,
  suites: [],
  not_executed: [],
};
if (skipOriginal) {
  for (const n of ["vbl", "vtl"])
    summary.suites.push(JSON.parse(readFileSync(join(OUT, `original-${n}.json`), "utf8")));
}
if (!skipOriginal) {
  const r = spawnSync(process.execPath, ["tests/regression/run-original-suites.mjs"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  for (const n of ["vbl", "vtl"])
    summary.suites.push(JSON.parse(readFileSync(join(OUT, `original-${n}.json`), "utf8")));
}
for (const [name, dir] of [
  ["unit", "tests/unit"],
  ["integration", "tests/integration"],
  ["security", "tests/security"],
  ["end-to-end", "tests/end-to-end"],
  ["browser", "tests/browser"],
]) {
  const f = files(dir);
  if (f.length) {
    const r = node(["--test", ...f], `new-${name}`);
    summary.suites.push(r);
    console.log(`${name}: ${r.status} (${r.passed}/${r.tests})`);
  }
}
summary.not_executed.push(
  "Docker build/compose (no Docker daemon in the build environment; compose YAML parse only)",
  "nginx -t, TLS, HSTS and WebSocket through nginx (no nginx)",
  "Real main-portal integration (portal does not exist yet; contracts are exercised with a signed stand-in)",
  "A real OIDC identity provider (the in-repo test provider was used)",
  "CI pipelines on a CI service (references checked only)",
  "Prometheus/Grafana/Alertmanager loading the generated rules and dashboard",
  "24-hour soak (a 3-minute soak ran) and load on the target host",
  "systemd install and reboot survival on a real host (systemd-analyze verify only)",
  "Screen-reader review, Kiswahili translation review, external penetration test",
  "Real SMTP / portal-sync / roster-drop delivery by the VBL workers",
);
writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
const bad = summary.suites.filter((s) => s.status !== "passed");
console.log(
  bad.length ? `FAILED: ${bad.map((s) => s.suite).join(", ")}` : "ALL EXECUTED SUITES PASSED",
);
process.exit(bad.length ? 1 : 0);
