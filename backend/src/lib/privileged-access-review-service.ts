// A37 SEC053 — privileged access review. Lists every privileged account (SUPER_ADMIN, ICT_ADMIN, PRINCIPAL, REGISTRAR, HR_OFFICER, FINANCE_OFFICER, AUDITOR), every account holding an active
// delegation of administration, and every service account, with flags (no MFA, idle 45+ days, holds delegations, service account). Same keep / reduce / remove decisions and second-person
// sign-off as the data-access review; a super administrator can only be reviewed by a super administrator or an auditor.
import { prisma } from "./prisma.js";
import { PRIVILEGED } from "./access-review-rules.js";
import { daysInactive } from "./access-review-rules.js";
import { privilegedFlags } from "./a37-sec-rules.js";
import * as core from "./access-campaign-core.js";
export async function openReview(
  actor: { id: string; role: string },
  title: string,
  dueAt: Date,
  now = new Date(),
) {
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { in: [...PRIVILEGED] as never } },
    select: {
      id: true,
      email: true,
      role: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
    },
    take: 2000,
  });
  const dels = await prisma.adminDelegation
    .groupBy({
      by: ["delegateId"],
      where: { revokedAt: null, expiresAt: { gt: now } },
      _count: { _all: true },
    })
    .catch(() => [] as { delegateId: string; _count: { _all: number } }[]);
  const dmap = new Map(dels.map((d) => [d.delegateId, d._count._all]));
  const extra = await prisma.user.findMany({
    where: {
      isActive: true,
      id: { in: [...dmap.keys()] },
      role: { notIn: [...PRIVILEGED] as never },
    },
    select: {
      id: true,
      email: true,
      role: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
    },
    take: 500,
  });
  const items: {
    userId: string;
    subject: string;
    role: string;
    areas: string[];
    decision: null;
    flags: ReturnType<typeof privilegedFlags>;
  }[] = [...users, ...extra].map((u) => ({
    userId: u.id,
    subject: u.email,
    role: u.role,
    areas: ["privileged"],
    decision: null,
    flags: privilegedFlags({
      role: u.role,
      isActive: true,
      mfaEnabled: u.mfaEnabled,
      daysIdle: daysInactive(u, now),
      delegations: dmap.get(u.id) ?? 0,
    }),
  }));
  const sas = await prisma.serviceAccount.findMany({
    where: { status: "active" },
    select: { id: true, name: true, scopes: true },
    take: 500,
  });
  for (const s of sas)
    items.push({
      userId: s.id,
      subject: s.name,
      role: "SERVICE_ACCOUNT",
      areas: s.scopes as string[],
      decision: null,
      flags: privilegedFlags({
        role: "SERVICE_ACCOUNT",
        isActive: true,
        mfaEnabled: true,
        daysIdle: 0,
        delegations: 0,
        serviceAccount: true,
      }),
    });
  return core.open(actor, "privileged", title, dueAt, items, now);
}
export const decide = core.decide,
  signOff = core.signOff,
  board = (actor: { role: string }, campaignId?: string) =>
    core.board(actor, "privileged", campaignId);
