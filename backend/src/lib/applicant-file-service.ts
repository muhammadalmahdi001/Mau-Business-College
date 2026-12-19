// B2 — staff "applicant file": one read of everything the journey knows about an application.
import { prisma } from "./prisma.js";
import { staffApplication, staffNames } from "./adm-common.js";

export async function searchApplicants(q: string) {
  const term = q.trim();
  if (term.length < 2) return [];
  const rows = await prisma.application.findMany({
    where: {
      OR: [
        { refNumber: { contains: term, mode: "insensitive" } },
        { fullName: { contains: term, mode: "insensitive" } },
        { email: { contains: term, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      refNumber: true,
      fullName: true,
      status: true,
      programme: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  return rows.map((r) => ({
    id: r.id,
    refNumber: r.refNumber,
    fullName: r.fullName,
    status: r.status,
    programme: r.programme.name,
  }));
}

export async function applicantFile(applicationId: string) {
  const app = await staffApplication(applicationId);
  const [events, closure, offers, appeals, requests, corrections] = await Promise.all([
    prisma.admApplicationEvent.findMany({
      where: { applicationId },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.admClosure.findUnique({ where: { applicationId } }),
    prisma.admOffer.count({ where: { applicationId } }),
    prisma.admAppeal.count({ where: { applicationId } }),
    prisma.admInfoRequest.count({ where: { applicationId, status: "open" } }),
    prisma.admCorrectionRequest.count({ where: { applicationId, status: "pending" } }),
  ]);
  const names = await staffNames(events.map((e) => e.actorId));
  return {
    id: app.id,
    refNumber: app.refNumber,
    fullName: app.fullName,
    email: app.email,
    phone: app.phone,
    programme: app.programme.name,
    studyMode: app.studyMode,
    kcseIndex: app.kcseIndex,
    kcseGrade: app.kcseGrade,
    status: app.status,
    decisionNote: app.decisionNote,
    closed: closure?.kind ?? null,
    counts: { offers, appeals, openRequests: requests, pendingCorrections: corrections },
    events: events.map((e) => ({
      id: e.id,
      title: e.title,
      detail: e.detail,
      kind: e.kind,
      visible: e.visibleToApplicant,
      by: e.actorId ? (names.get(e.actorId) ?? e.actorRole ?? "") : "System",
      at: e.createdAt,
    })),
  };
}
