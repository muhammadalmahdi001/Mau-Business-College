// A37 DATA002 — trainer import. The account must already exist with the TRAINER role (imports never create logins); the service adds the Trainer record
// with staff number, department and TVETA licence, refusing a second record for the same account or a staff number another trainer holds.
import { prisma } from "./prisma.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  emptyResult,
  lc,
  toDate,
  uniq,
} from "./import-kit-37.js";
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const users = await prisma.user.findMany({
    where: { email: { in: uniq(rows.map((r) => r.email)) } },
    select: { id: true, email: true, role: true, trainer: { select: { id: true } } },
  });
  const by = new Map(users.map((u) => [lc(u.email), u]));
  const nums = await prisma.trainer.findMany({
    where: { staffNumber: { in: uniq(rows.map((r) => r.staffNumber)) } },
    select: { staffNumber: true },
  });
  const taken = new Set(nums.map((n) => lc(n.staffNumber ?? "")));
  rows.forEach((r, i) => {
    const u = by.get(lc(r.email));
    if (u?.trainer) out.set(i + 2, "This account already has a trainer record");
    else if (r.staffNumber && taken.has(lc(r.staffNumber)))
      out.set(i + 2, "Another trainer already has this staff number");
  });
  return out;
}
export async function commit(_actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  for (const { line, r } of rows) {
    try {
      const user = await prisma.user.findUnique({ where: { email: r.email } });
      if (!user)
        throw new Error("Create the trainer's account before importing the trainer record");
      if (user.role !== "TRAINER")
        throw new Error(`The account's role is ${user.role}; it must be TRAINER`);
      const t = await prisma.trainer.create({
        data: {
          userId: user.id,
          fullName: r.fullName.trim(),
          staffNumber: r.staffNumber || null,
          department: r.department || null,
          tvetaLicenceNumber: r.tvetaLicenceNumber || null,
          licenceExpiry: r.licenceExpiry ? toDate(r.licenceExpiry) : null,
        },
      });
      res.createdIds.push({ type: "trainer", id: t.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const trainerImporter: Importer = { existing, commit };
