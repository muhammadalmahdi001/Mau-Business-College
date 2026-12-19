// A41 REL005 — environment secret register. Records WHICH secrets each environment needs and a short fingerprint of the current value (first 8 hex of its SHA-256), never the value. `check` compares the register with what this running process actually has (by name only) and reports missing secrets, weak production values and drift between two environments; `rotate` records a new fingerprint and the rotation time; secrets older than 180 days are flagged.
import { prisma } from "./prisma.js";
import {
  BASE_REQUIRED,
  driftBetween,
  fingerprint,
  missingSecrets,
  secretProblem,
  weakSecret,
} from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function register(
  actor: Actor,
  o: { environment: string; keyName: string; required?: boolean; value?: string },
) {
  mustManage(actor);
  const bad = secretProblem(o.environment, o.keyName);
  if (bad) return fail(400, bad);
  if (o.value && weakSecret(o.value, o.environment))
    return fail(400, "That value is too weak for production (24+ characters, not a common word).");
  const fp = o.value ? fingerprint(o.value) : null;
  const row = await prisma.environmentSecretRegister.upsert({
    where: { environment_keyName: { environment: o.environment, keyName: o.keyName } },
    create: {
      environment: o.environment,
      keyName: o.keyName,
      required: o.required ?? true,
      fingerprint: fp,
      rotatedAt: fp ? new Date() : null,
      registeredById: actor.id,
    },
    update: {
      required: o.required ?? true,
      ...(fp ? { fingerprint: fp, rotatedAt: new Date() } : {}),
    },
  });
  await append(actor.id, "SECRET_REGISTERED", {
    environment: o.environment,
    detail: { keyName: o.keyName, fingerprint: fp },
  });
  return { ...row, note: "The value itself is not stored." };
}
export async function rotate(actor: Actor, environment: string, keyName: string, value: string) {
  mustManage(actor);
  if (weakSecret(value, environment)) return fail(400, "That value is too weak for production.");
  const row = await prisma.environmentSecretRegister.findUnique({
    where: { environment_keyName: { environment, keyName } },
  });
  if (!row) return fail(404, "Register the secret first.");
  const fp = fingerprint(value);
  if (fp === row.fingerprint)
    return fail(409, "That is the same value as before; a rotation needs a new one.");
  const u = await prisma.environmentSecretRegister.update({
    where: { id: row.id },
    data: { fingerprint: fp, rotatedAt: new Date() },
  });
  await append(actor.id, "SECRET_ROTATED", { environment, detail: { keyName, fingerprint: fp } });
  return { environment, keyName, fingerprint: u.fingerprint, rotatedAt: u.rotatedAt };
}
export async function requiredFor(environment: string) {
  const rows = await prisma.environmentSecretRegister.findMany({
    where: { environment, required: true },
    select: { keyName: true },
    take: 500,
  });
  return [...new Set([...BASE_REQUIRED, ...rows.map((r) => r.keyName)])];
}
export async function missingFor(environment: string, env: NodeJS.ProcessEnv = process.env) {
  return missingSecrets(
    await requiredFor(environment),
    new Set(Object.keys(env).filter((k) => (env[k] ?? "") !== "")),
  );
}
export async function check(actor: Actor, environment: string, now = new Date()) {
  mustRead(actor);
  const rows = await prisma.environmentSecretRegister.findMany({
    where: { environment },
    orderBy: { keyName: "asc" },
    take: 500,
  });
  return {
    environment,
    required: await requiredFor(environment),
    missingInThisProcess: await missingFor(environment),
    notRotatedIn180Days: rows
      .filter((r) => r.rotatedAt && now.getTime() - r.rotatedAt.getTime() > 180 * 86_400_000)
      .map((r) => r.keyName),
    neverFingerprinted: rows.filter((r) => !r.fingerprint).map((r) => r.keyName),
    registered: rows.map((r) => ({
      keyName: r.keyName,
      required: r.required,
      fingerprint: r.fingerprint,
      rotatedAt: r.rotatedAt,
    })),
  };
}
export async function drift(actor: Actor, a: string, b: string) {
  mustRead(actor);
  const [x, y] = await Promise.all(
    [a, b].map((e) =>
      prisma.environmentSecretRegister.findMany({
        where: { environment: e },
        select: { keyName: true },
        take: 500,
      }),
    ),
  );
  return {
    first: a,
    second: b,
    ...driftBetween(
      x.map((r) => r.keyName),
      y.map((r) => r.keyName),
    ),
  };
}
