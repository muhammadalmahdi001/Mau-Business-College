// B3 ADS-017 — one timeline per application, assembled from journey events, messages, document reviews, offers, appeals and staff audit rows.
import { prisma } from "./prisma.js";
import { audit, fail, staffNames, type Actor } from "./adm-common.js";
import {
  auditTitle,
  filterTrail,
  mergeTrail,
  searchProblem,
  trailCsv,
  type TrailEntry,
} from "./adm-audit-trail-rules.js";

export async function findApplications(q: string) {
  const bad = searchProblem(q);
  if (bad) fail(400, bad);
  const t = q.trim();
  const rows = await prisma.application.findMany({
    where: {
      OR: [
        { refNumber: { contains: t, mode: "insensitive" } },
        { fullName: { contains: t, mode: "insensitive" } },
        { email: { contains: t, mode: "insensitive" } },
      ],
    },
    include: { programme: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  return rows.map((a) => ({
    id: a.id,
    refNumber: a.refNumber,
    name: a.fullName,
    email: a.email,
    programme: a.programme.name,
    status: a.status,
  }));
}

async function build(
  applicationId: string,
): Promise<{
  header: { refNumber: string; name: string; programme: string; status: string };
  entries: TrailEntry[];
}> {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { programme: { select: { name: true } } },
  });
  if (!app) fail(404, "Application not found.");
  const [events, messages, reviews, offers, appeals, audits, results] = await Promise.all([
    prisma.admApplicationEvent.findMany({ where: { applicationId } }),
    prisma.admMessage.findMany({ where: { applicationId } }),
    prisma.admDocumentReview.findMany({ where: { applicationId } }),
    prisma.admOffer.findMany({ where: { applicationId } }),
    prisma.admAppeal.findMany({ where: { applicationId }, include: { events: true } }),
    prisma.auditLog.findMany({
      where: { entityType: "Application", entityId: applicationId, action: { startsWith: "B" } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.admEligibilityResult.findMany({ where: { applicationId } }),
  ]);
  const names = await staffNames([
    ...events.map((e) => e.actorId),
    ...messages.map((m) => m.sentById),
    ...reviews.map((r) => r.reviewedById),
    ...offers.map((o) => o.issuedById),
    ...appeals.flatMap((a) => a.events.map((e) => e.actorId)),
    ...audits.map((a) => a.userId),
    ...results.map((r) => r.evaluatedById),
  ]);
  const by = (id: string | null | undefined, role?: string | null) =>
    id ? (names.get(id) ?? "Staff") : role ? role.replace(/_/g, " ").toLowerCase() : "System";
  const iso = (d: Date) => d.toISOString();
  const entries = mergeTrail([
    events.map((e) => ({
      at: iso(e.createdAt),
      source: "event" as const,
      title: e.title,
      detail: e.detail ?? "",
      by: by(e.actorId, e.actorRole),
      visibleToApplicant: e.visibleToApplicant,
    })),
    messages.map((m) => ({
      at: iso(m.createdAt),
      source: "message" as const,
      title: `${m.direction === "inbound" ? "Received" : "Sent"}: ${m.subject}`,
      detail: `Delivered via ${m.deliveredVia ?? m.channel}`,
      by: by(m.sentById),
      visibleToApplicant: true,
    })),
    reviews.map((r) => ({
      at: iso(r.createdAt),
      source: "document" as const,
      title: r.status === "accepted" ? "Document accepted" : "Document needs replacement",
      detail: r.reason ?? "",
      by: by(r.reviewedById),
      visibleToApplicant: true,
    })),
    offers.map((o) => ({
      at: iso(o.issuedAt),
      source: "offer" as const,
      title: `Offer version ${o.version} (${o.status})`,
      detail: o.overrideReason
        ? `Over-capacity override: ${o.overrideReason}`
        : `Intake ${o.intakeKey}`,
      by: by(o.issuedById),
      visibleToApplicant: true,
    })),
    appeals.flatMap((a) => [
      {
        at: iso(a.createdAt),
        source: "appeal" as const,
        title: "Appeal filed",
        detail: a.grounds,
        by: "Applicant",
        visibleToApplicant: true,
      },
      ...a.events.map((e) => ({
        at: iso(e.createdAt),
        source: "appeal" as const,
        title: `Appeal ${e.action.replace(/_/g, " ")}`,
        detail: e.note ?? "",
        by: by(e.actorId),
        visibleToApplicant: true,
      })),
    ]),
    results.map((r) => ({
      at: iso(r.createdAt),
      source: "eligibility" as const,
      title: `Eligibility ${r.outcome}`,
      detail: r.releasedAt ? "Released to the applicant" : "Not yet released",
      by: by(r.evaluatedById),
      visibleToApplicant: !!r.releasedAt,
    })),
    audits.map((a) => ({
      at: iso(a.createdAt),
      source: "audit" as const,
      title: auditTitle(a.action),
      detail: "",
      by: by(a.userId),
      visibleToApplicant: false,
    })),
  ]);
  return {
    header: {
      refNumber: app.refNumber,
      name: app.fullName,
      programme: app.programme.name,
      status: app.status,
    },
    entries,
  };
}

export async function trail(
  actor: Actor,
  applicationId: string,
  f: { sources?: string[]; staffOnly?: boolean; q?: string },
) {
  const { header, entries } = await build(applicationId);
  await audit(actor, "TRAIL_VIEWED", applicationId, {});
  return { ...header, total: entries.length, entries: filterTrail(entries, f) };
}

export async function trailExport(actor: Actor, applicationId: string) {
  const { header, entries } = await build(applicationId);
  await audit(actor, "TRAIL_EXPORTED", applicationId, {});
  return { filename: `audit-trail-${header.refNumber}.csv`, csv: trailCsv(entries) };
}
