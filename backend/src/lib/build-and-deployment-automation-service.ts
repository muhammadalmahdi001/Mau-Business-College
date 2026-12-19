// A44 DEV020 — build and deployment automation: checks the repository has the build, container, CI, preflight and entrypoint pieces a release needs, and writes the ordered deploy plan for a version.
import { releaseReadiness, deployPlan, semverOk } from "./a44-dev-rules.js";
import { readRel, existsRel, listDirs, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { fail, mustBeDev, type Actor } from "./a44-kit.js";

export async function readiness(actor: Actor) {
  mustBeDev(actor);
  const pkg = readRel("package.json");
  if (!pkg) return { available: false, note: NOT_DEPLOYED };
  const entry = readRel("docker-entrypoint.sh") ?? "";
  const r = releaseReadiness(JSON.parse(pkg), {
    dockerfile: existsRel("Dockerfile"),
    compose: existsRel("docker-compose.yml"),
    workflow: existsRel(".github/workflows"),
    preflight: existsRel("scripts/release-preflight.mjs"),
    entrypoint: /migrate\s+deploy/.test(entry),
    envExample: existsRel(".env.example"),
    migrations: listDirs("prisma/migrations").length,
  });
  return { available: true, ...r };
}
export async function plan(actor: Actor, version: string) {
  mustBeDev(actor);
  if (!semverOk(version)) fail(400, "Use a version like 1.4.0.");
  const hasMig = listDirs("prisma/migrations").length > 0 || !existsRel("prisma");
  return { version, steps: deployPlan(version, hasMig) };
}
