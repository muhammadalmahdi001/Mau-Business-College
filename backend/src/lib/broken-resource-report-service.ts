// A36 LIB028 — broken-resource reporting. A reader reports a dead link or unreadable file (one report per reader per resource, stored only under an anonymous key via the A35 ResourceFlag); at three open reports the resource is marked unavailable and librarians are alerted; resolving the reports puts it back and tells the people who follow it.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { respondentKey } from "./a35-fdb-rules.js";
import { secret } from "./survey-core.js";
import { brokenDetailProblem, shouldMarkUnavailable } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
import { announceAvailable } from "./library-availability-notification-service.js";
export async function reportBroken(userId: string, resourceId: string, detail?: string) {
  const r = await resourceOf(resourceId);
  const bad = brokenDetailProblem(detail);
  if (bad) return fail(400, bad);
  const key = respondentKey(`library_resource:${resourceId}`, userId, secret());
  const prior = await prisma.resourceFlag.findUnique({
    where: {
      resourceType_resourceId_reporterKey: {
        resourceType: "library_resource",
        resourceId,
        reporterKey: key,
      },
    },
  });
  if (prior) return { reported: true, already: true };
  await prisma.resourceFlag.create({
    data: {
      resourceType: "library_resource",
      resourceId,
      reporterKey: key,
      reason: "broken_link",
      detail: detail?.trim() || null,
    },
  });
  const open = await prisma.resourceFlag.count({
    where: { resourceType: "library_resource", resourceId, reason: "broken_link", status: "open" },
  });
  const m = await metaOfResource(resourceId);
  let marked = false;
  if (shouldMarkUnavailable(open, m.availability)) {
    await prisma.libraryResourceMeta.update({
      where: { id: m.id },
      data: { availability: "unavailable", ...touchMeta() },
    });
    marked = true;
    for (const id of await activeUsersWithRole("LIBRARIAN", 5))
      await notify(
        id,
        "Resource reported broken",
        `"${r.title}" has ${open} open reports and was marked unavailable.`,
      );
    await audit(null, "LIBRARY_RESOURCE_AUTO_UNAVAILABLE", "LibraryResource", resourceId, {
      reports: open,
    });
  }
  return { reported: true, openReports: open, markedUnavailable: marked };
}
export async function brokenQueue(actor: Actor) {
  staffOnly(actor);
  const rows = await prisma.resourceFlag.groupBy({
    by: ["resourceId"],
    where: { resourceType: "library_resource", reason: "broken_link", status: "open" },
    _count: { _all: true },
  });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: rows.map((r) => r.resourceId) } },
        select: { id: true, title: true, externalUrl: true },
      })
    ).map((r) => [r.id, r]),
  );
  return rows
    .map((r) => ({
      resourceId: r.resourceId,
      title: res.get(r.resourceId)?.title,
      url: res.get(r.resourceId)?.externalUrl,
      reports: r._count._all,
    }))
    .sort((a, b) => b.reports - a.reports);
}
export async function resolveBroken(actor: Actor, resourceId: string, note?: string) {
  staffOnly(actor);
  const r = await prisma.resourceFlag.updateMany({
    where: { resourceType: "library_resource", resourceId, reason: "broken_link", status: "open" },
    data: { status: "resolved", resolvedAt: new Date() },
  });
  const m = await metaOfResource(resourceId);
  if (m.availability === "unavailable") {
    await prisma.libraryResourceMeta.update({
      where: { id: m.id },
      data: { availability: "available", ...touchMeta() },
    });
    await announceAvailable(resourceId);
  }
  await audit(actor.id, "LIBRARY_BROKEN_RESOLVED", "LibraryResource", resourceId, {
    reports: r.count,
    note,
  });
  return { resolved: r.count };
}
