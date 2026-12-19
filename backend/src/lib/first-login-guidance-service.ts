// A39 ONB004 — first-login guidance. For the first two weeks after an account is created (until the person dismisses it) guidance() returns what to do first: the right onboarding checklist for their role (started for them), the next unfinished item, the tutorials that go with it, and the help and support links. dismiss() hides it for good. Nothing is shown to established users.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { audienceOf, showFirstLogin } from "./a39-onb-rules.js";
import { seedStarter } from "./help-seed.js";
import * as student from "./student-onboarding-service.js";
import * as trainer from "./trainer-onboarding-service.js";
import * as admin from "./administrator-onboarding-service.js";
type Actor = { id: string; role: string };
export async function guidance(user: Actor, now = new Date()) {
  const [u, st] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { createdAt: true, lastLoginAt: true },
    }),
    prisma.firstLoginState.findUnique({ where: { userId: user.id } }),
  ]);
  if (!u) return fail(404, "No such user.");
  if (!st)
    await prisma.firstLoginState
      .create({ data: { userId: user.id, firstSeenAt: now } })
      .catch(() => undefined);
  if (!showFirstLogin(u, st, now)) return { show: false };
  await seedStarter();
  const aud = audienceOf(user.role);
  const list =
    aud === "STUDENT"
      ? await student.begin(user)
      : aud === "TRAINER"
        ? await trainer.begin(user)
        : aud === "ADMIN"
          ? await admin.begin(user)
          : null;
  const items = (list && "items" in list ? list.items : []) as {
      key: string;
      title: string;
      detail: string;
      helpSlug?: string;
      done: boolean;
    }[],
    next = (list && "next" in list ? list.next : null) as {
      key: string;
      title: string;
      detail: string;
      helpSlug?: string;
    } | null;
  return {
    show: true,
    welcome:
      aud === "STUDENT"
        ? "Welcome. Here are the first things to do."
        : aud === "TRAINER"
          ? "Welcome. Set up your teaching space in a few steps."
          : "Welcome. Start with these administration basics.",
    progressPct: list && "pct" in list ? list.pct : 0,
    next,
    tutorials: items
      .filter((i) => i.helpSlug && !i.done)
      .map((i) => ({ slug: i.helpSlug, title: i.title }))
      .slice(0, 4),
    links: { helpCentre: "/student/help", support: "/student/support" },
  };
}
export async function dismiss(user: Actor, now = new Date()) {
  await prisma.firstLoginState.upsert({
    where: { userId: user.id },
    create: { userId: user.id, dismissedAt: now },
    update: { dismissedAt: now },
  });
  return { dismissed: true };
}
