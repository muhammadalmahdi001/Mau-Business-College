// A44 EXTN003 — extension configuration management: settings are checked against the manifest's schema (type, range, options, required), secret settings are encrypted at rest and shown masked, and each change is recorded.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { configCheck, maskConfig, type Manifest } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustBeDev, asObj, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

const keyBytes = () =>
  createHash("sha256")
    .update(process.env.EXT_SECRET_KEY ?? process.env.JWT_SECRET ?? "dev-extension-key")
    .digest();
export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `enc:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
}
export function unseal(s: string): string {
  const [, iv, tag, data] = s.split(":");
  const d = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}
const sealedAll = (schema: Manifest["config"], values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => [
      k,
      schema?.[k]?.secret && typeof v === "string" && v ? seal(v) : v,
    ]),
  );
export async function set(actor: Actor, key: string, values: Record<string, unknown>) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (e.status === "removed") fail(409, "This extension was removed.");
  const schema = (e.manifest as unknown as Manifest).config ?? {};
  const merged = { ...resolve(schema, asObj(e.config)), ...values };
  const r = configCheck(schema, merged);
  if (r.problems.length) fail(400, r.problems[0]);
  await prisma.a44Extension.update({
    where: { key },
    data: { config: j(sealedAll(schema, r.values)) },
  });
  await record(key, "config_set", actor.id, { keys: Object.keys(values) });
  await audit(actor.id, "extn.config", "A44Extension", e.id, { keys: Object.keys(values) });
  return { key, config: maskConfig(schema, r.values) };
}
const resolve = (schema: NonNullable<Manifest["config"]>, stored: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(stored).map(([k, v]) => [
      k,
      schema[k]?.secret && typeof v === "string" && v.startsWith("enc:") ? unseal(v) : v,
    ]),
  );
export async function view(actor: Actor, key: string) {
  mustBeDev(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  const schema = (e.manifest as unknown as Manifest).config ?? {};
  const plain = resolve(schema, asObj(e.config));
  return {
    key,
    schema,
    config: maskConfig(schema, plain),
    problems: configCheck(schema, plain).problems,
  };
}
/** For the extension's own handlers: the real values, never returned through the API. */
export async function valuesFor(key: string) {
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return {};
  return resolve((e.manifest as unknown as Manifest).config ?? {}, asObj(e.config));
}
