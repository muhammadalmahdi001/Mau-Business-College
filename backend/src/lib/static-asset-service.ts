// A39 PERF006 — static asset optimisation. probe() fetches the site's HTML shell, finds the scripts, styles and fonts it references, and checks each response's headers: fingerprinted files cached for 30 days and immutable, the HTML shell revalidated, text assets compressed. Needs FRONTEND_URL (or a url passed in) to reach the deployed site; the nginx template in frontend/ is where the headers are set.
import { fail } from "./a35-kit.js";
import { assetHeaderProblems } from "./a39-perf-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"];
const HEAD = { "accept-encoding": "gzip, br" };
export const referencedAssets = (html: string, base: string) =>
  [
    ...new Set(
      [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|woff2?|svg|png|jpg|webp))"/g)]
        .map((m) => {
          try {
            return new URL(m[1], base).toString();
          } catch {
            return "";
          }
        })
        .filter(Boolean),
    ),
  ].slice(0, 40);
export async function probe(actor: { role: string }, url?: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const base = url ?? process.env.FRONTEND_URL;
  if (!base)
    return fail(409, "Set FRONTEND_URL (or give the site address) so the assets can be checked.");
  const root = await fetch(base, { headers: HEAD, signal: AbortSignal.timeout(10_000) }).catch(
    () => null,
  );
  if (!root || !root.ok) return fail(502, "The site did not answer.");
  const html = await root.text(),
    urls = [base, ...referencedAssets(html, base)],
    out = [] as { url: string; problems: string[]; status: number }[];
  for (const u of urls) {
    const r =
      u === base
        ? root
        : await fetch(u, { headers: HEAD, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!r) {
      out.push({ url: u, status: 0, problems: ["Did not respond."] });
      continue;
    }
    out.push({
      url: u,
      status: r.status,
      problems: assetHeaderProblems(u, Object.fromEntries(r.headers.entries())),
    });
  }
  return {
    checked: out.length,
    withProblems: out.filter((o) => o.problems.length).length,
    results: out.filter((o) => o.problems.length || o.status !== 200).slice(0, 50),
  };
}
