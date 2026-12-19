// A37 SEC020 — encryption key management. Data-encryption keys are versioned: each version names the environment variable that holds it (the key itself never enters the database), exactly one
// is "active" for new writes, and older versions stay readable until every record has been re-encrypted. rotate() adds the next version and retires the active one; reencryptAll() moves sealed
// fields to the active key in batches; compromised() marks a version unusable and queues its records for re-encryption. Rotation is also entered in the key register (A36) for reminders.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  activeKey,
  keyVersionProblem,
  openField,
  reencryptNeeded,
  sealField,
  sealedVersion,
  type KeyVer,
} from "./a37-sec-rules.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
const secretOf = (envName: string) => process.env[envName] ?? null;
export const versions = async (): Promise<KeyVer[]> =>
  (await prisma.encryptionKeyVersion.findMany({ orderBy: { version: "desc" }, take: 50 })).map(
    (v) => ({ version: v.version, envName: v.envName, status: v.status }),
  );
/** The key new data is sealed with. When no version is registered the SECRETS_ENCRYPTION_KEY / JWT secret fallback keeps v0 working. */
export async function current(): Promise<{ version: number; secret: string }> {
  const a = activeKey(await versions());
  if (a) {
    const s = secretOf(a.envName);
    if (!s) return fail(500, `The active encryption key variable ${a.envName} is not set.`);
    return { version: a.version, secret: s };
  }
  const s = process.env.FIELD_ENCRYPTION_KEY ?? process.env.JWT_SECRET;
  if (!s) return fail(500, "No encryption key is configured.");
  return { version: 0, secret: s };
}
export async function secretFor(version: number): Promise<string> {
  if (version === 0)
    return (
      process.env.FIELD_ENCRYPTION_KEY ??
      process.env.JWT_SECRET ??
      fail(500, "No encryption key is configured.")
    );
  const v = await prisma.encryptionKeyVersion.findUnique({ where: { version } });
  if (!v) return fail(500, `Key version ${version} is not registered.`);
  if (v.status === "compromised")
    return fail(423, `Key version ${version} was marked compromised and can no longer decrypt.`);
  return secretOf(v.envName) ?? fail(500, `${v.envName} is not set.`);
}
export async function rotate(
  actor: { id: string; role: string },
  envName: string,
  now = new Date(),
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const vs = await versions();
  const bad = keyVersionProblem({ envName }, vs);
  if (bad) return fail(400, bad);
  if (!secretOf(envName) || secretOf(envName)!.length < 32)
    return fail(
      400,
      `${envName} must be set on the server to a random value of at least 32 characters before it can become the active key.`,
    );
  const next = (vs[0]?.version ?? 0) + 1;
  await prisma.encryptionKeyVersion.updateMany({
    where: { status: "active" },
    data: { status: "retired", retiredAt: now },
  });
  const row = await prisma.encryptionKeyVersion.create({
    data: { version: next, envName, createdById: actor.id },
  });
  await prisma.keyRegisterEntry.upsert({
    where: { name: `data-key-${envName}` },
    create: {
      name: `data-key-${envName}`,
      purpose: "field encryption",
      rotateEveryDays: 365,
      lastRotatedAt: now,
      nextDueAt: new Date(now.getTime() + 365 * 86_400_000),
      ownerId: actor.id,
    },
    update: {
      lastRotatedAt: now,
      nextDueAt: new Date(now.getTime() + 365 * 86_400_000),
      status: "active",
    },
  });
  await audit(actor.id, "ENCRYPTION_KEY_ROTATED", "EncryptionKeyVersion", row.id, {
    version: next,
  });
  return {
    version: next,
    envName,
    next: "Run re-encryption to move existing records to the new key.",
  };
}
export async function reencryptAll(actor: { id: string; role: string }, batch = 200) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await current();
  let moved = 0,
    failed = 0;
  const rows = await prisma.sealedField.findMany({
    where: { keyVersion: { lt: cur.version } },
    take: Math.min(batch, 1000),
  });
  for (const r of rows) {
    try {
      const plain = openField(
        r.ciphertext,
        await secretFor(sealedVersion(r.ciphertext) ?? 0),
        r.entityType,
      );
      if (plain === null) throw new Error("undecryptable");
      await prisma.sealedField.update({
        where: { id: r.id },
        data: {
          ciphertext: sealField(plain, cur.secret, cur.version, r.entityType),
          keyVersion: cur.version,
        },
      });
      moved++;
    } catch {
      failed++;
    }
  }
  const left = await prisma.sealedField.count({ where: { keyVersion: { lt: cur.version } } });
  await audit(actor.id, "ENCRYPTION_REENCRYPT", "SealedField", "batch", { moved, failed, left });
  return { moved, failed, remaining: left };
}
export async function markCompromised(actor: { id: string; role: string }, version: number) {
  if (!["SUPER_ADMIN"].includes(actor.role))
    return fail(403, "Only a super administrator can mark a key compromised.");
  const v = await prisma.encryptionKeyVersion.findUnique({ where: { version } });
  if (!v) return fail(404, "No such key version.");
  if (v.status === "active")
    return fail(409, "Rotate to a new key first, then mark the old one compromised.");
  await prisma.encryptionKeyVersion.update({ where: { version }, data: { status: "compromised" } });
  await audit(actor.id, "ENCRYPTION_KEY_COMPROMISED", "EncryptionKeyVersion", v.id, { version });
  return {
    version,
    status: "compromised",
    affectedRecords: await prisma.sealedField.count({ where: { keyVersion: version } }),
  };
}
export async function status(actor: { role: string }) {
  if (![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const vs = await versions();
  const cur = activeKey(vs);
  return {
    versions: await Promise.all(
      vs.map(async (v) => ({
        ...v,
        keySet: !!secretOf(v.envName),
        records: await prisma.sealedField.count({ where: { keyVersion: v.version } }),
      })),
    ),
    activeVersion: cur?.version ?? 0,
    needReencrypt: cur
      ? await prisma.sealedField.count({ where: { keyVersion: { lt: cur.version } } })
      : 0,
  };
}
export { reencryptNeeded };
