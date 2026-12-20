/** Text helpers shared by identity, notification and accessibility services (Batch 4). */
export const stripDiacritics = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const squash = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
export const fold = (s: string) => stripDiacritics(squash(s)).toLowerCase();
export const tokens = (s: string) =>
  fold(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
const PARTICLES = new Set(["de", "van", "bin", "binti", "al", "wa", "ole", "ap"]);
export function properCase(name: string): string {
  return squash(name)
    .split(" ")
    .map((w, i) =>
      w
        .split("-")
        .map((p) => {
          const low = p.toLowerCase();
          if (i > 0 && PARTICLES.has(low)) return low;
          if (/^(o'|d')/.test(low))
            return low[0].toUpperCase() + "'" + low.charAt(2).toUpperCase() + low.slice(3);
          if (/^mc[a-z]/.test(low)) return "Mc" + low.charAt(2).toUpperCase() + low.slice(3);
          return low.charAt(0).toUpperCase() + low.slice(1);
        })
        .join("-"),
    )
    .join(" ");
}
export const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);
export const uniq = <T>(xs: T[]) => [...new Set(xs)];
