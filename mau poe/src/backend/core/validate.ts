/** Small shared helpers for the record-validation services (Batch 2). */
export class Problems {
  list: string[] = [];
  check(cond: unknown, msg: string): boolean {
    if (!cond) this.list.push(msg);
    return !!cond;
  }
  get ok() {
    return this.list.length === 0;
  }
}
export const isoOk = (s?: string) => !!s && !isNaN(Date.parse(s));
export const words = (s?: string) => (s ?? "").trim().split(/\s+/).filter(Boolean).length;
export const DAY = 86400000;
export const daysBetween = (a: string, b: string) =>
  Math.floor((Date.parse(b) - Date.parse(a)) / DAY);
export function addWorkingDays(startIso: string, n: number): string {
  let d = new Date(startIso);
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + DAY);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left--;
  }
  return d.toISOString();
}
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const stdev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
export const round1 = (n: number) => Math.round(n * 10) / 10;
/** Detects a cycle in a directed graph given as id -> dependency ids; returns one cycle path or null. */
export function findCycle(g: Record<string, string[]>): string[] | null {
  const state: Record<string, 0 | 1 | 2> = {};
  const stack: string[] = [];
  const dfs = (n: string): string[] | null => {
    state[n] = 1;
    stack.push(n);
    for (const m of g[n] ?? []) {
      if (state[m] === 1) return [...stack.slice(stack.indexOf(m)), m];
      if (!state[m]) {
        const c = dfs(m);
        if (c) return c;
      }
    }
    stack.pop();
    state[n] = 2;
    return null;
  };
  for (const n of Object.keys(g))
    if (!state[n]) {
      const c = dfs(n);
      if (c) return c;
    }
  return null;
}
