// A36 LIB027 — library authentication integration. Issues a 5-minute signed sign-on ticket for the signed-in person (their id and role) that an outside library system can verify with the shared secret (LIBRARY_SSO_SECRET), and verifies tickets presented back. Learners with a blocked account never get one. NOT run against a real library system here — none is available in the sandbox.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { signonTicket, verifySignon } from "./a36-lib-rules.js";
import { providerOf } from "./library-provider-core.js";
const secret = () => process.env.LIBRARY_SSO_SECRET?.trim() || "";
export async function issueTicket(actor: { id: string; role: string }, now = Date.now()) {
  if (!secret()) return fail(503, "Library sign-on isn't configured (LIBRARY_SSO_SECRET).");
  const u = await prisma.user.findUnique({ where: { id: actor.id }, select: { isActive: true } });
  if (!u?.isActive) return fail(403, "This account is not active.");
  const p = await providerOf("signon").catch(() => null);
  await audit(actor.id, "LIBRARY_SSO_TICKET_ISSUED", "User", actor.id);
  return {
    ticket: signonTicket(secret(), actor.id, actor.role, now),
    expiresInSeconds: 300,
    launch: p ? `${p.baseUrl.replace(/\/+$/, "")}?ticket=` : null,
  };
}
export async function verifyTicket(ticket: string, now = Date.now()) {
  if (!secret()) return fail(503, "Library sign-on isn't configured.");
  const v = verifySignon(secret(), ticket, now);
  if (!v) return { valid: false };
  const u = await prisma.user.findUnique({
    where: { id: v.userId },
    select: { isActive: true, email: true },
  });
  return u?.isActive ? { valid: true, userId: v.userId, role: v.role } : { valid: false };
}
