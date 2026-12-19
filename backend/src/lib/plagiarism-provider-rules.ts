// A30 INTG020 — contract for an external plagiarism-detection provider. Pure: config, request body, response parsing.
// The provider is any HTTPS service that accepts POST {text, submissionId} with a bearer key and answers
// {score: 0-100, sources: [{title?, url?, percent}]}. Nothing is faked when it is not configured.
export type ProviderConfig = {
  configured: boolean;
  name: string;
  url: string | null;
  problems: string[];
};
export type ExternalSource = { title: string | null; url: string | null; percent: number };
export type ExternalResult = { score: number; sources: ExternalSource[] };

export const MAX_TEXT_CHARS = 200_000;

export function providerConfig(env: NodeJS.ProcessEnv = process.env): ProviderConfig {
  const url = env.PLAGIARISM_PROVIDER_URL?.trim() || null;
  const key = env.PLAGIARISM_PROVIDER_KEY;
  const name =
    (env.PLAGIARISM_PROVIDER_NAME || "external")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 30) || "external";
  const problems: string[] = [];
  if (!url) problems.push("PLAGIARISM_PROVIDER_URL is not set.");
  else if (!/^https:\/\//i.test(url))
    problems.push("PLAGIARISM_PROVIDER_URL must use https because student work is sent to it.");
  if (!key) problems.push("PLAGIARISM_PROVIDER_KEY is not set.");
  return {
    configured: problems.length === 0,
    name,
    url: url ? url.replace(/\/\/[^/@]*@/, "//") : null,
    problems,
  };
}

export function buildRequest(
  text: string,
  submissionId: string,
): { body: string; truncated: boolean } {
  const truncated = text.length > MAX_TEXT_CHARS;
  return { body: JSON.stringify({ submissionId, text: text.slice(0, MAX_TEXT_CHARS) }), truncated };
}

export function parseResponse(json: unknown): ExternalResult | string {
  if (!json || typeof json !== "object") return "The provider returned something that is not JSON.";
  const o = json as Record<string, unknown>;
  const score = Number(o.score);
  if (!Number.isFinite(score) || score < 0 || score > 100)
    return "The provider's score must be a number from 0 to 100.";
  const raw = Array.isArray(o.sources) ? o.sources : [];
  const sources: ExternalSource[] = raw.slice(0, 25).flatMap((s) => {
    if (!s || typeof s !== "object") return [];
    const r = s as Record<string, unknown>;
    const percent = Number(r.percent);
    if (!Number.isFinite(percent)) return [];
    const url = typeof r.url === "string" && /^https?:\/\//i.test(r.url) ? r.url : null;
    return [
      {
        title: typeof r.title === "string" ? r.title.slice(0, 200) : null,
        url,
        percent: Math.min(100, Math.max(0, percent)),
      },
    ];
  });
  return { score: Math.round(score * 10) / 10, sources };
}
