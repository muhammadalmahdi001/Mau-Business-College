// A30 LIVE036 — pure diagnostics for the external conferencing provider (BigBlueButton). Never returns the secret.
export type ConferencingStatus = {
  provider: "bigbluebutton";
  configured: boolean;
  serverHost: string | null;
  algorithm: string;
  problems: string[];
};

const ALGORITHMS = ["sha1", "sha256", "sha512"];

export function conferencingStatus(env: NodeJS.ProcessEnv = process.env): ConferencingStatus {
  const problems: string[] = [];
  const raw = env.BBB_SERVER_URL?.trim();
  const secret = env.BBB_SHARED_SECRET;
  const algorithm = (env.BBB_CHECKSUM_ALGORITHM || "sha1").toLowerCase();
  let host: string | null = null;
  if (!raw) problems.push("BBB_SERVER_URL is not set.");
  else {
    try {
      const u = new URL(raw);
      host = u.host;
      if (u.protocol !== "https:")
        problems.push(
          "BBB_SERVER_URL should use https so join links and the shared secret are not exposed.",
        );
      if (u.username || u.password) problems.push("BBB_SERVER_URL must not contain credentials.");
    } catch {
      problems.push("BBB_SERVER_URL is not a valid URL.");
    }
  }
  if (!secret) problems.push("BBB_SHARED_SECRET is not set.");
  else if (secret.length < 16)
    problems.push("BBB_SHARED_SECRET looks too short to be a real BigBlueButton secret.");
  if (!ALGORITHMS.includes(algorithm))
    problems.push(`BBB_CHECKSUM_ALGORITHM must be one of ${ALGORITHMS.join(", ")}.`);
  return {
    provider: "bigbluebutton",
    configured: !!raw && !!secret,
    serverHost: host,
    algorithm,
    problems,
  };
}

// BBB's API root answers without a checksum with <returncode>SUCCESS</returncode> and a version.
export function parseBbbRoot(xml: string): { ok: boolean; version: string | null } {
  const ok = /<returncode>\s*SUCCESS\s*<\/returncode>/i.test(xml);
  const v = /<version>\s*([^<\s]+)\s*<\/version>/i.exec(xml);
  return { ok, version: v ? v[1] : null };
}
