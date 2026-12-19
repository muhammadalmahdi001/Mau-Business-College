// A37 SEC019 — encryption of sensitive identifiers at rest. National ID, passport, KRA PIN, bank account and guardian ID numbers are stored in SealedField as AES-256-GCM ciphertext under
// the active key version (SEC020), with a keyed blind index so "is this ID already registered?" can be answered without keeping the number in clear. Reads are role-gated and audited; most
// screens only get the masked form (last four characters). migrateStaffNationalIds() moves existing StaffProfile.nationalIdNo values in and blanks the plain column.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  blindIndex,
  fieldProblem,
  maskId,
  openField,
  sealField,
  sealedVersion,
} from "./a37-sec-rules.js";
import { current, secretFor } from "./key-management-service.js";
const WRITERS = ["SUPER_ADMIN", "HR_OFFICER", "REGISTRAR", "ADMISSIONS_OFFICER", "FINANCE_OFFICER"],
  READERS = ["SUPER_ADMIN", "HR_OFFICER", "REGISTRAR"];
export async function put(
  actor: { id: string; role: string },
  entityType: string,
  entityId: string,
  kind: string,
  plain: string,
) {
  if (!WRITERS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = fieldProblem(kind, plain);
  if (bad) return fail(400, bad);
  const k = await current(),
    bi = blindIndex(plain, k.secret, kind);
  const dup = await prisma.sealedField.findFirst({
    where: { kind, blindIndex: bi, NOT: { entityType, entityId } },
    select: { entityType: true },
  });
  if (dup) return fail(409, "This number is already registered to another record.");
  await prisma.sealedField.upsert({
    where: { entityType_entityId_kind: { entityType, entityId, kind } },
    create: {
      entityType,
      entityId,
      kind,
      ciphertext: sealField(plain.trim(), k.secret, k.version, entityType),
      blindIndex: bi,
      keyVersion: k.version,
      createdById: actor.id,
    },
    update: {
      ciphertext: sealField(plain.trim(), k.secret, k.version, entityType),
      blindIndex: bi,
      keyVersion: k.version,
    },
  });
  await audit(actor.id, "SENSITIVE_FIELD_STORED", entityType, entityId, { kind });
  return { stored: true, masked: maskId(plain.trim()) };
}
export async function reveal(
  actor: { id: string; role: string },
  entityType: string,
  entityId: string,
  kind: string,
  reason: string,
) {
  if (!READERS.includes(actor.role)) return fail(403, "Not allowed.");
  if (reason.trim().length < 5) return fail(400, "State why you need the full number.");
  const r =
    (await prisma.sealedField.findUnique({
      where: { entityType_entityId_kind: { entityType, entityId, kind } },
    })) ?? fail(404, "Nothing stored.");
  const plain = openField(
    r.ciphertext,
    await secretFor(sealedVersion(r.ciphertext) ?? 0),
    entityType,
  );
  if (plain === null) return fail(500, "The stored value could not be decrypted.");
  await audit(actor.id, "SENSITIVE_FIELD_REVEALED", entityType, entityId, {
    kind,
    reason: reason.slice(0, 200),
  });
  return { value: plain };
}
export async function masked(actor: { role: string }, entityType: string, entityId: string) {
  if (!WRITERS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.sealedField.findMany({ where: { entityType, entityId }, take: 20 });
  const out: Record<string, string> = {};
  for (const r of rows) {
    const p = openField(
      r.ciphertext,
      await secretFor(sealedVersion(r.ciphertext) ?? 0),
      entityType,
    );
    out[r.kind] = p ? maskId(p) : "(unreadable)";
  }
  return out;
}
export async function exists(actor: { role: string }, kind: string, plain: string) {
  if (!WRITERS.includes(actor.role)) return fail(403, "Not allowed.");
  const k = await current();
  return {
    registered: !!(await prisma.sealedField.findFirst({
      where: { kind, blindIndex: blindIndex(plain, k.secret, kind) },
      select: { id: true },
    })),
  };
}
export async function migrateStaffNationalIds(actor: { id: string; role: string }, batch = 200) {
  if (!["SUPER_ADMIN"].includes(actor.role))
    return fail(403, "Only a super administrator can run this.");
  const rows = await prisma.staffProfile.findMany({
    where: { nationalIdNo: { not: null } },
    select: { id: true, nationalIdNo: true },
    take: Math.min(batch, 1000),
  });
  let moved = 0,
    skipped = 0;
  for (const r of rows) {
    const n = r.nationalIdNo!;
    if (fieldProblem("nationalId", n)) {
      skipped++;
      continue;
    }
    try {
      await put(actor, "StaffProfile", r.id, "nationalId", n);
      await prisma.staffProfile.update({ where: { id: r.id }, data: { nationalIdNo: null } });
      moved++;
    } catch {
      skipped++;
    }
  }
  return {
    moved,
    skipped,
    remaining: await prisma.staffProfile.count({ where: { nationalIdNo: { not: null } } }),
  };
}
