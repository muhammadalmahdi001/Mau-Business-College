// A41 REL019 — dependency update management. An administrator pastes the output of `npm outdated --json` (the server has no network) for the backend or frontend; the service keeps only direct dependencies, works out patch/minor/major, rates the risk (major = high, core packages = medium, a known advisory lowers the bar to act), and records an update plan per package and target version. Plans move proposed → testing → approved → applied (or rejected); approval needs a recorded test pass; a major upgrade needs an applying note.
import { prisma } from "./prisma.js";
import { bumpKind, depMoveProblem, readDeps, riskOf, DEP_STATES } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
export const AREAS = ["backend", "frontend"];
export function directDeps(area: string, root = process.cwd()) {
  const f = join(root, area === "frontend" ? "../frontend" : ".", "package.json");
  return existsSync(f) ? readDeps(JSON.parse(readFileSync(f, "utf8"))) : {};
}
export async function ingest(
  actor: Actor,
  area: string,
  outdated: Record<string, { current?: string; wanted?: string; latest?: string }>,
  advisories: string[] = [],
  root?: string,
) {
  mustManage(actor);
  if (!AREAS.includes(area)) return fail(400, `Area: ${AREAS.join(", ")}.`);
  const direct = directDeps(area, root),
    adv = new Set(advisories);
  let created = 0,
    skipped = 0;
  for (const [name, v] of Object.entries(outdated)) {
    if (!(name in direct) || !v.current || !v.latest) {
      skipped++;
      continue;
    }
    const bump = bumpKind(v.current, v.latest);
    if (!bump) {
      skipped++;
      continue;
    }
    const exists = await prisma.dependencyUpdatePlan.findUnique({
      where: {
        area_packageName_targetVersion: { area, packageName: name, targetVersion: v.latest },
      },
    });
    if (exists) {
      skipped++;
      continue;
    }
    await prisma.dependencyUpdatePlan.create({
      data: {
        packageName: name,
        area,
        currentVersion: v.current,
        targetVersion: v.latest,
        bump,
        risk: riskOf(name, bump, adv.has(name)),
        advisory: adv.has(name) ? "Known security advisory" : null,
      },
    });
    created++;
  }
  await append(actor.id, "DEPENDENCY_PLANS_INGESTED", { detail: { area, created, skipped } });
  return { created, skipped };
}
export async function move(
  actor: Actor,
  id: string,
  to: string,
  o: { note?: string; testPassed?: boolean } = {},
) {
  mustManage(actor);
  if (!(DEP_STATES as readonly string[]).includes(to))
    return fail(400, `Status: ${DEP_STATES.join(", ")}.`);
  const p = await prisma.dependencyUpdatePlan.findUnique({ where: { id } });
  if (!p) return fail(404, "Plan not found.");
  const tested = !!p.testedAt || !!o.testPassed,
    bad = depMoveProblem({ from: p.status, to, risk: p.risk, tested, note: o.note });
  if (bad) return fail(409, bad);
  const u = await prisma.dependencyUpdatePlan.update({
    where: { id },
    data: {
      status: to,
      decidedById: actor.id,
      note: o.note?.trim() ?? p.note,
      ...(o.testPassed && !p.testedAt ? { testedAt: new Date() } : {}),
    },
  });
  await append(actor.id, "DEPENDENCY_" + to.toUpperCase(), {
    detail: { package: p.packageName, target: p.targetVersion },
  });
  return u;
}
export async function list(actor: Actor, status?: string) {
  mustRead(actor);
  const rows = await prisma.dependencyUpdatePlan.findMany({
    where: status ? { status } : {},
    take: 300,
  });
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  return rows.sort(
    (a, b) =>
      Number(!!b.advisory) - Number(!!a.advisory) ||
      (rank[a.risk] ?? 3) - (rank[b.risk] ?? 3) ||
      a.packageName.localeCompare(b.packageName),
  );
}
export async function summary(actor: Actor) {
  mustRead(actor);
  const g = await prisma.dependencyUpdatePlan.groupBy({
    by: ["status", "risk"],
    _count: { _all: true },
  });
  return {
    counts: g.map((x) => ({ status: x.status, risk: x.risk, count: x._count._all })),
    withAdvisory: await prisma.dependencyUpdatePlan.count({
      where: { advisory: { not: null }, status: { notIn: ["applied", "rejected"] } },
    }),
  };
}
