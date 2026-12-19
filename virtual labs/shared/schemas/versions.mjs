// @ts-check
// INT-194: the contract version registry and migration path. Today only v1 exists. When a v2 is introduced it is added to SUPPORTED, a
// migration v2 -> v1 (or v1 -> v2) is registered here, and `normalise()` upgrades an incoming envelope to the version the gateway speaks
// internally, so a v1 client keeps working unchanged while v2 clients are accepted. tests/unit/batch2-tools.test.mjs proves the mechanism
// with a synthetic v2.
export const CURRENT = "v1";
export const SUPPORTED = ["v1"];
/** { fromVersion: (envelope) => envelope in the next version }. Each migration must be pure and idempotent. */
export const MIGRATIONS = {};
export function normalise(
  env,
  { supported = SUPPORTED, migrations = MIGRATIONS, current = CURRENT } = {},
) {
  if (!env || typeof env !== "object") throw new Error("envelope must be an object");
  let e = env,
    hops = 0;
  if (!supported.includes(e.version))
    throw new Error(
      `contract version ${JSON.stringify(e.version)} is not supported (supported: ${supported.join(", ")})`,
    );
  while (e.version !== current) {
    const m = migrations[e.version];
    if (!m || ++hops > 5) throw new Error(`no migration path from ${e.version} to ${current}`);
    e = m(e);
  }
  return e;
}
