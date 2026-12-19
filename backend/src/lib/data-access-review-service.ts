// A37 SEC049 — periodic data-access review. Opens a campaign listing every active account that can reach a sensitive data area (finance, student records, staff records, results, audit logs —
// derived from the role→area map), with flags for no MFA, long inactivity and wide access (3+ areas). Reviewers decide keep / reduce / remove per account; a second person signs the review off
// when every account has a decision. "remove" notifies the account holder. Complements the A32 review of dormant accounts.
import { prisma } from "./prisma.js";
import { areasFor } from "./a37-sec-rules.js";
import { daysInactive } from "./access-review-rules.js";
import * as core from "./access-campaign-core.js";
export async function openReview(
  actor: { id: string; role: string },
  title: string,
  dueAt: Date,
  now = new Date(),
) {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      email: true,
      role: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
    },
    take: 5000,
  });
  const items = users
    .map((u) => ({ u, areas: areasFor(u.role) }))
    .filter((x) => x.areas.length)
    .map(({ u, areas }) => ({
      userId: u.id,
      subject: u.email,
      role: u.role,
      areas,
      decision: null,
      flags: [
        !u.mfaEnabled && "no_mfa",
        daysInactive(u, now) > 90 && "inactive_90d",
        areas.length >= 3 && "wide_access",
      ].filter(Boolean) as string[],
    }));
  return core.open(actor, "data_access", title, dueAt, items, now);
}
export const decide = core.decide,
  signOff = core.signOff,
  board = (actor: { role: string }, campaignId?: string) =>
    core.board(actor, "data_access", campaignId);
