// A36 IAM032 — duplicate account detection. Compares phone numbers, e-mail names and person names across students and staff, scores each pair, and lists likely and possible duplicates for the registrar to review; the registrar confirms (flagging both for merge by hand) or dismisses a pair so it isn't shown again. Also checked on the way in for a new person.
import { prisma } from "./prisma.js";
import { audit, fail, displayName } from "./a35-kit.js";
import {
  duplicateSignals,
  isLikelyDuplicate,
  isPossibleDuplicate,
  type Ident,
} from "./a36-iam-rules.js";
import { readSetting, writeSetting } from "./iam-signin-core.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"];
async function idents(): Promise<Ident[]> {
  const us = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      email: true,
      phone: true,
      student: { select: { fullName: true } },
      trainer: { select: { fullName: true } },
    },
    take: 5000,
  });
  return us.map((u) => ({
    id: u.id,
    email: u.email,
    phone: u.phone,
    name: u.student?.fullName ?? u.trainer?.fullName ?? null,
  }));
}
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export async function scan(actor: { role: string }) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const all = await idents();
  const dismissed = new Set(await readSetting<string[]>("iam.duplicatesDismissed", []));
  const out: { a: string; b: string; score: number; reasons: string[]; level: string }[] = [];
  const byPhone = new Map<string, Ident[]>();
  const bucket = new Map<string, Ident[]>();
  for (const i of all) {
    const k = (i.name ?? i.email.split("@")[0])
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .slice(0, 3);
    (bucket.get(k) ?? bucket.set(k, []).get(k)!).push(i);
  }
  for (const g of bucket.values())
    for (let x = 0; x < g.length; x++)
      for (let y = x + 1; y < g.length; y++) {
        const s = duplicateSignals(g[x], g[y]);
        if (isPossibleDuplicate(s.score) && !dismissed.has(key(g[x].id, g[y].id)))
          out.push({
            a: g[x].id,
            b: g[y].id,
            ...s,
            level: isLikelyDuplicate(s.score) ? "likely" : "possible",
          });
      }
  void byPhone;
  return out.sort((p, q) => q.score - p.score).slice(0, 100);
}
export async function checkNew(
  actor: { role: string },
  cand: { email: string; phone?: string | null; name?: string | null },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const me: Ident = {
    id: "new",
    email: cand.email,
    phone: cand.phone ?? null,
    name: cand.name ?? null,
  };
  const hits = (await idents())
    .map((i) => ({ userId: i.id, email: i.email, ...duplicateSignals(me, i) }))
    .filter((h) => isPossibleDuplicate(h.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  return { duplicates: hits, block: hits.some((h) => isLikelyDuplicate(h.score)) };
}
export async function dismissPair(actor: { id: string; role: string }, a: string, b: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await readSetting<string[]>("iam.duplicatesDismissed", []);
  const k = key(a, b);
  if (!cur.includes(k))
    await writeSetting("iam.duplicatesDismissed", [...cur, k].slice(-2000), actor.id);
  await audit(actor.id, "DUPLICATE_DISMISSED", "User", a, { other: b });
  return { dismissed: true };
}
export async function confirmPair(actor: { id: string; role: string }, a: string, b: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const names = [await displayName(a), await displayName(b)];
  await audit(actor.id, "DUPLICATE_CONFIRMED", "User", a, { other: b, names });
  return {
    confirmed: true,
    next: "Keep the account with the history, archive the other, and move any records by hand.",
  };
}
