// B3 — pure helpers shared by the executive rules (no database imports, so rule tests can load them).
export const monthKey = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
export const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));
export const lastMonths = (n: number, now: Date) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1 - i), 1));
    return monthKey(d);
  });
