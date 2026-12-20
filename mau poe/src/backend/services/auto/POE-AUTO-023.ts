import { defineService } from "../../core/service";

export interface Finding {
  level: "error" | "warning";
  field: string;
  message: string;
}
const COMMON = [
  "password",
  "changeme",
  "secret",
  "12345678",
  "qwerty",
  "letmein",
  "admin",
  "measur",
  "oivbdt",
];

/** Rough Shannon entropy in bits for a secret, so "aaaaaaaa…" of 40 characters is not accepted as strong. */
export function entropyBits(s: string): number {
  const f = new Map<string, number>();
  for (const c of s) f.set(c, (f.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of f.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h * s.length;
}

/** Checks the startup configuration BEFORE the subsystem accepts traffic; errors stop the boot, warnings are logged. */
export default defineService<
  {
    env: "development" | "production" | "test";
    secret: string;
    dataDir?: string | null;
    tzOffsetMinutes?: number;
    allowDevActorHeader?: boolean;
    publicBaseUrl?: string;
    port?: number;
    features?: Record<string, boolean>;
    knownFeatures?: string[];
  },
  { ok: boolean; findings: Finding[]; secretEntropyBits: number }
>(
  { code: "POE-AUTO-023", name: "Validate startup configuration before serving", roles: "any" },
  (c) => {
    const f: Finding[] = [];
    const bits = Math.round(entropyBits(c.secret));
    if (c.secret.length < 32)
      f.push({ level: "error", field: "secret", message: "must be at least 32 characters" });
    else if (bits < 100)
      f.push({
        level: "error",
        field: "secret",
        message: `only about ${bits} bits of entropy; use a random value (e.g. 48 random bytes, base64)`,
      });
    if (COMMON.some((w) => c.secret.toLowerCase().includes(w)))
      f.push({ level: "error", field: "secret", message: "contains a guessable word" });
    if (c.env === "production") {
      if (c.allowDevActorHeader)
        f.push({
          level: "error",
          field: "allowDevActorHeader",
          message: "the development actor header must never be enabled in production",
        });
      if (!c.dataDir)
        f.push({
          level: "error",
          field: "dataDir",
          message: "production needs a data directory (in-memory data is lost on restart)",
        });
      if (c.publicBaseUrl && !c.publicBaseUrl.startsWith("https://"))
        f.push({ level: "error", field: "publicBaseUrl", message: "must be https in production" });
    } else if (c.dataDir === null || c.dataDir === undefined)
      f.push({
        level: "warning",
        field: "dataDir",
        message: "running in memory: nothing is saved",
      });
    if (
      c.tzOffsetMinutes !== undefined &&
      (!Number.isInteger(c.tzOffsetMinutes) || Math.abs(c.tzOffsetMinutes) > 14 * 60)
    )
      f.push({
        level: "error",
        field: "tzOffsetMinutes",
        message: "must be a whole number of minutes within +/-14h",
      });
    if (c.tzOffsetMinutes !== undefined && c.tzOffsetMinutes % 15 !== 0)
      f.push({
        level: "warning",
        field: "tzOffsetMinutes",
        message: "unusual offset; Kenya is +180",
      });
    if (c.port !== undefined && (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535))
      f.push({ level: "error", field: "port", message: "must be 1-65535" });
    for (const k of Object.keys(c.features ?? {}))
      if (c.knownFeatures && !c.knownFeatures.includes(k))
        f.push({
          level: "warning",
          field: `features.${k}`,
          message: "unknown feature flag (typo?)",
        });
    return { ok: !f.some((x) => x.level === "error"), findings: f, secretEntropyBits: bits };
  },
);
