// A41 REL008 — release versioning. ICT administrators create a release record with a semantic version (major.minor.patch, or -rc.N for a candidate, or a patch-only hotfix); the service refuses a version that already exists, is not higher than the latest stable, or does not fit its channel, and can suggest the next version for a major, minor or patch change. The git commit is recorded when known.
import { prisma } from "./prisma.js";
import { bumpVersion, cmpVersion, parseVersion, versionProblem } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function latestStable() {
  const rows = await prisma.releaseRecord.findMany({
    where: { channel: { in: ["stable", "hotfix"] }, status: { notIn: ["rejected"] } },
    select: { version: true },
    take: 500,
  });
  return (
    rows
      .map((r) => r.version)
      .filter((v) => parseVersion(v))
      .sort((a, b) => cmpVersion(parseVersion(b)!, parseVersion(a)!))[0] ?? null
  );
}
export async function suggest(actor: Actor) {
  mustRead(actor);
  const cur = await latestStable();
  return {
    current: cur,
    next: {
      major: bumpVersion(cur ?? "0.0.0", "major"),
      minor: bumpVersion(cur ?? "0.0.0", "minor"),
      patch: bumpVersion(cur ?? "0.0.0", "patch"),
    },
  };
}
export async function create(
  actor: Actor,
  o: {
    version: string;
    channel?: string;
    summary: string;
    commitSha?: string;
    migrationNames?: string[];
  },
) {
  mustManage(actor);
  const channel = o.channel ?? "stable",
    version = o.version.trim().replace(/^v/, ""),
    existing = (await prisma.releaseRecord.findMany({ select: { version: true }, take: 2000 })).map(
      (r) => r.version,
    ),
    bad = versionProblem(version, channel, existing, await latestStable());
  if (bad) return fail(400, bad);
  if (o.summary.trim().length < 10) return fail(400, "Write a summary of at least 10 characters.");
  if (o.commitSha && !/^[0-9a-f]{7,40}$/i.test(o.commitSha))
    return fail(400, "The commit must be 7–40 hexadecimal characters.");
  const row = await prisma.releaseRecord.create({
    data: {
      version,
      channel,
      summary: o.summary.trim(),
      commitSha: o.commitSha ?? null,
      migrationNames: o.migrationNames ?? [],
      createdById: actor.id,
    },
  });
  await append(actor.id, "RELEASE_CREATED", { releaseId: row.id, detail: { version, channel } });
  return row;
}
export async function list(actor: Actor) {
  mustRead(actor);
  const rows = await prisma.releaseRecord.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  return rows.sort((a, b) => {
    const x = parseVersion(a.version),
      y = parseVersion(b.version);
    return x && y ? cmpVersion(y, x) : 0;
  });
}
export async function get(actor: Actor, id: string) {
  mustRead(actor);
  return (
    (await prisma.releaseRecord.findUnique({ where: { id } })) ?? fail(404, "Release not found.")
  );
}
