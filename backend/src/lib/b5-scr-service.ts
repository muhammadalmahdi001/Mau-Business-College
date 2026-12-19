// B5 SCR-010 — command injection review: scan the server source for process-spawning and code-evaluating calls, then ICT triages each one.
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, people, type Actor } from "./gov-common.js";
import * as R from "./b5-scr-rules.js";

export const REVIEWERS = ["ICT_ADMIN", "SUPER_ADMIN"] as const;
export const READERS = [...REVIEWERS, "AUDITOR", "QA_OFFICER"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayRead = (a: Actor) => {
  if (!isIn(READERS, a.role)) fail(403, "Not available for your role.");
};
const mayReview = (a: Actor) => {
  if (!isIn(REVIEWERS, a.role)) fail(403, "Only ICT can scan or triage.");
};

/** The server source folder: src/ in development, else the compiled dist/. The root is fixed; nothing from the request reaches the file system. */
export function sourceRoot(): string {
  const here = process.cwd();
  for (const d of ["src", "dist"]) {
    const p = path.join(here, d);
    if (existsSync(p)) return p;
  }
  return here;
}
async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!R.SKIP_DIRS.has(e.name)) await walk(path.join(dir, e.name), out);
    } else if (R.isScannable(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}
export async function scan(actor: Actor) {
  mayReview(actor);
  const root = sourceRoot();
  const files = await walk(root);
  const seen = new Map<
    string,
    {
      file: string;
      line: number;
      pattern: string;
      snippet: string;
      dynamicArg: boolean;
      risk: string;
    }
  >();
  for (const f of files) {
    const rel = path.relative(root, f).split(path.sep).join("/");
    const counts = new Map<string, number>();
    for (const h of R.scanSource(await readFile(f, "utf8"))) {
      const key = `${h.pattern}|${h.snippet}`;
      const occ = counts.get(key) ?? 0;
      counts.set(key, occ + 1);
      seen.set(R.fingerprint(rel, h, occ), {
        file: rel,
        line: h.line,
        pattern: h.pattern,
        snippet: h.snippet,
        dynamicArg: h.dynamicArg,
        risk: R.riskOf(h),
      });
    }
  }
  const now = new Date();
  const known = await prisma.secSinkReview.findMany({
    select: { id: true, fingerprint: true, status: true },
  });
  const kmap = new Map(known.map((k) => [k.fingerprint, k]));
  let created = 0;
  for (const [fp, h] of seen) {
    const k = kmap.get(fp);
    if (k)
      await prisma.secSinkReview.update({
        where: { id: k.id },
        data: {
          line: h.line,
          risk: h.risk,
          dynamicArg: h.dynamicArg,
          lastSeenAt: now,
          ...(k.status === "gone" ? { status: "open" } : {}),
        },
      });
    else {
      await prisma.secSinkReview.create({
        data: { fingerprint: fp, ...h, firstSeenAt: now, lastSeenAt: now },
      });
      created++;
    }
  }
  const missing = known.filter((k) => !seen.has(k.fingerprint) && k.status !== "gone");
  for (const k of missing)
    await prisma.secSinkReview.update({
      where: { id: k.id },
      data: { status: k.status === "fix_required" ? "fixed" : "gone" },
    });
  const row = await prisma.secSinkScan.create({
    data: {
      filesScanned: files.length,
      sinksFound: seen.size,
      newSinks: created,
      goneSinks: missing.length,
      ranById: actor.id,
    },
  });
  await audit(actor, "COMMAND_INJECTION_SCAN", "SecSinkScan", row.id, {
    files: files.length,
    sinks: seen.size,
    new: created,
    gone: missing.length,
  });
  return {
    filesScanned: files.length,
    sinksFound: seen.size,
    newSinks: created,
    goneSinks: missing.length,
  };
}
export async function list(actor: Actor, status: string | undefined) {
  mayRead(actor);
  const where = status && status !== "all" ? { status } : {};
  const rows = await prisma.secSinkReview.findMany({ where, take: 500 });
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  rows.sort(
    (a, b) =>
      (rank[a.risk] ?? 3) - (rank[b.risk] ?? 3) || a.file.localeCompare(b.file) || a.line - b.line,
  );
  const [who, last, all] = await Promise.all([
    people(rows.map((r) => r.reviewedById)),
    prisma.secSinkScan.findFirst({ orderBy: { ranAt: "desc" } }),
    prisma.secSinkReview.groupBy({ by: ["status", "risk"], _count: { _all: true } }),
  ]);
  const n = (f: (g: { status: string; risk: string }) => boolean) =>
    all.filter(f).reduce((a, g) => a + g._count._all, 0);
  return {
    items: rows.map((r) => ({
      id: r.id,
      file: r.file,
      line: r.line,
      pattern: r.pattern,
      snippet: r.snippet,
      dynamicArg: r.dynamicArg,
      risk: r.risk,
      status: r.status,
      rationale: r.rationale,
      reviewedBy: nameOf(who, r.reviewedById),
      reviewedAt: r.reviewedAt,
      firstSeenAt: r.firstSeenAt,
    })),
    lastScan: last
      ? {
          ranAt: last.ranAt,
          filesScanned: last.filesScanned,
          sinksFound: last.sinksFound,
          newSinks: last.newSinks,
          goneSinks: last.goneSinks,
        }
      : null,
    tally: {
      open: n((g) => g.status === "open"),
      openHigh: n((g) => g.status === "open" && g.risk === "high"),
      fixRequired: n((g) => g.status === "fix_required"),
      acceptedSafe: n((g) => g.status === "accepted_safe"),
    },
  };
}
export async function triage(actor: Actor, id: string, to: string, rationale: string) {
  mayReview(actor);
  const s = await prisma.secSinkReview.findUnique({ where: { id } });
  if (!s) fail(404, "That sink does not exist.");
  const bad = R.triageProblem({ role: actor.role, risk: s.risk, from: s.status, to, rationale });
  if (bad) fail(400, bad);
  await prisma.secSinkReview.update({
    where: { id },
    data: {
      status: to,
      rationale: rationale.trim(),
      reviewedById: actor.id,
      reviewedAt: new Date(),
    },
  });
  await audit(actor, "COMMAND_INJECTION_TRIAGED", "SecSinkReview", id, {
    to,
    risk: s.risk,
    file: s.file,
    line: s.line,
  });
  return { ok: true, status: to };
}
