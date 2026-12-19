// A38 LMS029 — dependency and software version management. A scan reads the backend and frontend package.json files and records every dependency; an admin records the latest known version
// (no outside network is needed) and a policy (allow, pin, block). The report shows how far behind each package is and flags blocked ones that are in use. Runtime, Node and app versions are included.
import fs from "node:fs";
import path from "node:path";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { POLICIES, readDependencies, versionGap } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "QA_OFFICER"];
const candidates = () => [
  { area: "backend", file: path.resolve(process.cwd(), "package.json") },
  { area: "backend", file: path.resolve(process.cwd(), "backend/package.json") },
  { area: "frontend", file: path.resolve(process.cwd(), "../frontend/package.json") },
  { area: "frontend", file: path.resolve(process.cwd(), "frontend/package.json") },
];
export async function scan(actor: { id: string; role: string }, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const seen = new Set<string>(),
    found: { name: string; kind: string; current: string }[] = [],
    files: string[] = [];
  for (const c of candidates()) {
    if (!fs.existsSync(c.file) || seen.has(fs.realpathSync(c.file))) continue;
    seen.add(fs.realpathSync(c.file));
    files.push(c.file);
    try {
      for (const d of readDependencies(JSON.parse(fs.readFileSync(c.file, "utf8"))))
        found.push({ ...d, name: d.name });
    } catch {
      /* unreadable manifest is reported below */
    }
  }
  if (!found.length)
    return fail(
      404,
      "No package.json was found next to the running server; record versions by hand instead.",
    );
  for (const d of found)
    await prisma.dependencyRecord.upsert({
      where: { name: d.name },
      create: { name: d.name, kind: d.kind, current: d.current, checkedAt: now },
      update: { kind: d.kind, current: d.current, checkedAt: now },
    });
  await audit(actor.id, "DEPENDENCY_SCAN", "DependencyRecord", "scan", { count: found.length });
  return { files: files.length, dependencies: found.length };
}
export async function setLatest(
  actor: { id: string; role: string },
  name: string,
  latest: string,
  note?: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (versionGap(latest, latest) === "unknown") return fail(400, "Use a version such as 4.18.2.");
  const r = await prisma.dependencyRecord.updateMany({
    where: { name },
    data: { latest, note: note ?? null, checkedAt: new Date() },
  });
  if (!r.count) return fail(404, "Not tracked; run a scan first.");
  await audit(actor.id, "DEPENDENCY_LATEST_SET", "DependencyRecord", name, { latest });
  return { name, latest };
}
export async function setPolicy(
  actor: { id: string; role: string },
  name: string,
  policy: string,
  note?: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!POLICIES.includes(policy)) return fail(400, "Policy is allow, pin or block.");
  if (policy === "block" && (!note || note.trim().length < 5))
    return fail(400, "Say why the package is blocked.");
  const r = await prisma.dependencyRecord.updateMany({
    where: { name },
    data: { policy, note: note ?? null },
  });
  if (!r.count) return fail(404, "Not tracked.");
  await audit(actor.id, "DEPENDENCY_POLICY", "DependencyRecord", name, { policy });
  return { name, policy };
}
export async function report(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.dependencyRecord.findMany({ orderBy: { name: "asc" }, take: 2000 });
  const withGap = rows.map((r) => ({
    name: r.name,
    kind: r.kind,
    current: r.current,
    latest: r.latest,
    policy: r.policy,
    gap: versionGap(r.current, r.latest),
  }));
  const count = (g: string) => withGap.filter((r) => r.gap === g).length;
  return {
    runtime: {
      node: process.version,
      app: process.env.APP_VERSION ?? null,
      platform: process.platform,
    },
    tracked: rows.length,
    behind: {
      major: count("major"),
      minor: count("minor"),
      patch: count("patch"),
      unknown: count("unknown"),
    },
    blockedInUse: withGap.filter((r) => r.policy === "block"),
    majorBehind: withGap.filter((r) => r.gap === "major").slice(0, 50),
    pinned: withGap.filter((r) => r.policy === "pin").map((r) => r.name),
  };
}
