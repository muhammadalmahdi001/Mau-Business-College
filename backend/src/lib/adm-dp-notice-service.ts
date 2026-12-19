// B3 APP-010 — the data-protection notice: staff publish versions, applicants read and acknowledge the current one.
import { prisma } from "./prisma.js";
import { audit, fail, myApplications, staffNames, type Actor } from "./adm-common.js";
import {
  coverage,
  missingTopics,
  needsAcknowledgement,
  noticeProblem,
  type NoticeDraft,
} from "./adm-dp-notice-rules.js";

const latest = () => prisma.admDpNotice.findFirst({ orderBy: { version: "desc" } });

/** Throws 428 until the applicant has acknowledged the current notice. Passes when no notice has been published yet. */
export async function assertNoticeAcknowledged(userId: string): Promise<void> {
  const current = await latest();
  if (!current) return;
  const ack = await prisma.admDpAcknowledgement.findFirst({
    where: { userId },
    orderBy: { noticeVersion: "desc" },
  });
  if (
    needsAcknowledgement({
      currentVersion: current.version,
      acknowledgedVersion: ack?.noticeVersion ?? null,
    })
  ) {
    fail(
      428,
      "Please read and accept the data-protection notice first. Open Data protection in your applicant menu.",
    );
  }
}

export async function publishNotice(actor: Actor, d: NoticeDraft) {
  const prev = await latest();
  const bad = noticeProblem(d, !!prev);
  if (bad) fail(400, bad);
  const row = await prisma.admDpNotice.create({
    data: {
      version: (prev?.version ?? 0) + 1,
      title: d.title.trim(),
      summary: d.summary.trim(),
      body: d.body.trim(),
      changeNote: d.changeNote.trim() || null,
      publishedById: actor.id,
    },
  });
  await audit(actor, "DP_NOTICE_PUBLISHED", `notice-${row.version}`, { version: row.version });
  return { ...row, missing: missingTopics(row.body) };
}

export async function previewNotice(d: NoticeDraft) {
  const prev = await latest();
  return {
    problem: noticeProblem(d, !!prev),
    missing: missingTopics(d.body),
    nextVersion: (prev?.version ?? 0) + 1,
  };
}

export async function noticeVersions() {
  const rows = await prisma.admDpNotice.findMany({ orderBy: { version: "desc" }, take: 50 });
  const names = await staffNames(rows.map((r) => r.publishedById));
  const acks = await prisma.admDpAcknowledgement.groupBy({
    by: ["noticeVersion"],
    _count: { _all: true },
  });
  return rows.map((r) => ({
    version: r.version,
    title: r.title,
    summary: r.summary,
    body: r.body,
    changeNote: r.changeNote,
    publishedBy: names.get(r.publishedById) ?? "Unknown user",
    publishedAt: r.publishedAt.toISOString(),
    acknowledged: acks.find((a) => a.noticeVersion === r.version)?._count._all ?? 0,
  }));
}

export async function currentForApplicant(userId: string) {
  const current = await latest();
  if (!current) return { notice: null, acknowledged: true, acknowledgedAt: null as string | null };
  const ack = await prisma.admDpAcknowledgement.findUnique({
    where: { userId_noticeVersion: { userId, noticeVersion: current.version } },
  });
  const apps = await myApplications(userId);
  return {
    notice: {
      version: current.version,
      title: current.title,
      summary: current.summary,
      body: current.body,
      changeNote: current.changeNote,
      publishedAt: current.publishedAt.toISOString(),
    },
    acknowledged: !!ack,
    acknowledgedAt: ack?.acknowledgedAt.toISOString() ?? null,
    applications: apps.map((a) => ({
      id: a.id,
      refNumber: a.refNumber,
      programme: a.programme.name,
    })),
  };
}

export async function acknowledge(userId: string, version: number, applicationId?: string) {
  const current = await latest();
  if (!current) fail(404, "There is no notice to accept yet.");
  if (version !== current.version)
    fail(409, "A newer version was published. Reload the page and read it first.");
  const existing = await prisma.admDpAcknowledgement.findUnique({
    where: { userId_noticeVersion: { userId, noticeVersion: version } },
  });
  if (existing) return existing;
  if (applicationId) {
    const mine = await myApplications(userId);
    if (!mine.some((a) => a.id === applicationId)) fail(404, "Application not found.");
  }
  return prisma.admDpAcknowledgement.create({
    data: { userId, noticeVersion: version, applicationId: applicationId ?? null },
  });
}

/** Staff report: applicants with an open application who have not accepted the current version. */
export async function acknowledgementReport() {
  const current = await latest();
  if (!current)
    return {
      version: null,
      applicants: 0,
      acknowledged: 0,
      coveragePct: 100,
      missing: [] as { name: string; email: string; reference: string; programme: string }[],
    };
  const apps = await prisma.application.findMany({
    where: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "ADMITTED", "WAITLISTED"] } },
    select: {
      id: true,
      refNumber: true,
      fullName: true,
      email: true,
      programme: { select: { name: true } },
    },
    take: 2000,
  });
  const users = await prisma.user.findMany({
    where: { email: { in: apps.map((a) => a.email.toLowerCase()), mode: "insensitive" } },
    select: { id: true, email: true },
  });
  const idByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
  const acks = await prisma.admDpAcknowledgement.findMany({
    where: { noticeVersion: current.version },
    select: { userId: true },
  });
  const done = new Set(acks.map((a) => a.userId));
  const missing = apps.filter((a) => {
    const uid = idByEmail.get(a.email.toLowerCase());
    return !uid || !done.has(uid);
  });
  return {
    version: current.version,
    applicants: apps.length,
    acknowledged: apps.length - missing.length,
    coveragePct: coverage(apps.length, apps.length - missing.length),
    missing: missing
      .slice(0, 200)
      .map((a) => ({
        name: a.fullName,
        email: a.email,
        reference: a.refNumber,
        programme: a.programme.name,
      })),
  };
}
