// A37 DATA012 — bulk user updates. The file names accounts by e-mail and the fields to change (phone, name, active flag, must-change-password). Preview shows a
// field-by-field diff; commit applies only real differences, writes one audit entry per changed field and one ImportChange row (before/after) so the update
// can be reverted. Guards: you cannot deactivate yourself, and a file can never deactivate the last active super administrator.
import { prisma } from "./prisma.js";
import { diffUserUpdate, lastAdminProblem, type Change, type UserNow } from "./a37-data-rules.js";
import { audit } from "./a35-kit.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  emptyResult,
  lc,
  uniq,
} from "./import-kit-37.js";
async function current(rows: Row[]) {
  const users = await prisma.user.findMany({
    where: { email: { in: uniq(rows.map((r) => r.email)) } },
    select: {
      id: true,
      email: true,
      phone: true,
      isActive: true,
      mustChangePassword: true,
      student: { select: { fullName: true } },
      trainer: { select: { fullName: true } },
      staff: { select: { fullName: true } },
    },
  });
  return new Map(
    users.map((u) => [
      lc(u.email),
      {
        id: u.id,
        now: {
          email: u.email,
          phone: u.phone,
          isActive: u.isActive,
          mustChangePassword: u.mustChangePassword,
          fullName: u.student?.fullName ?? u.trainer?.fullName ?? u.staff?.fullName ?? null,
        } as UserNow,
      },
    ]),
  );
}
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const cur = await current(rows);
  rows.forEach((r, i) => {
    const c = cur.get(lc(r.email));
    if (!c) out.set(i + 2, "No account has this e-mail");
    else if (!diffUserUpdate(i + 2, r, c.now).length)
      out.set(i + 2, "Nothing would change for this account");
  });
  return out;
}
/** Preview helper for the route: every change that would be made, nothing written. */
export async function previewChanges(rows: Row[]): Promise<Change[]> {
  const cur = await current(rows);
  return rows.flatMap((r, i) => {
    const c = cur.get(lc(r.email));
    return c ? diffUserUpdate(i + 2, r, c.now) : [];
  });
}
export async function commit(actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  res.changes = [];
  const cur = await current(rows.map((x) => x.r));
  const admins = (
    await prisma.user.findMany({
      where: { role: "SUPER_ADMIN", isActive: true },
      select: { email: true },
    })
  ).map((a) => a.email);
  const allChanges = rows.flatMap(({ line, r }) => {
    const c = cur.get(lc(r.email));
    return c ? diffUserUpdate(line, r, c.now) : [];
  });
  const guard = lastAdminProblem(allChanges, admins);
  for (const { line, r } of rows) {
    try {
      if (
        guard &&
        allChanges.some(
          (c) =>
            c.line === line &&
            c.field === "isActive" &&
            c.after === "false" &&
            admins.map(lc).includes(lc(c.email)),
        )
      )
        throw new Error(guard);
      const c = cur.get(lc(r.email));
      if (!c) throw new Error("No account has this e-mail");
      const changes = diffUserUpdate(line, r, c.now);
      if (!changes.length) throw new Error("Nothing would change for this account");
      if (c.id === actor.id && changes.some((x) => x.field === "isActive" && x.after === "false"))
        throw new Error("You cannot deactivate your own account");
      const data: Record<string, unknown> = {};
      for (const x of changes) {
        if (x.field === "phone") data.phone = x.after;
        if (x.field === "isActive") data.isActive = x.after === "true";
        if (x.field === "mustChangePassword") data.mustChangePassword = x.after === "true";
      }
      if (Object.keys(data).length) await prisma.user.update({ where: { id: c.id }, data });
      const name = changes.find((x) => x.field === "fullName");
      if (name) {
        const w = { where: { userId: c.id }, data: { fullName: name.after } };
        const a = await prisma.student.updateMany(w),
          b = await prisma.trainer.updateMany(w),
          s = await prisma.staffProfile.updateMany(w);
        if (a.count + b.count + s.count === 0)
          throw new Error("The account has no learner, trainer or staff profile to rename");
      }
      for (const x of changes)
        await audit(actor.id, "USER_BULK_UPDATED", "User", c.id, {
          field: x.field,
          before: x.field === "phone" ? "(hidden)" : x.before,
          after: x.field === "phone" ? "(hidden)" : x.after,
          line,
        });
      res.changes.push(...changes.map((x) => ({ ...x, userId: c.id }) as Change));
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const userUpdateImporter: Importer = { existing, commit };
