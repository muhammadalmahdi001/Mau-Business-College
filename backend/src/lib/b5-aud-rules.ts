// B5 AUD-011 financial-control testing rules. Pure (no database).
export const AREAS = [
  { id: "receipts", label: "Fee receipts" },
  { id: "payments", label: "Payments and expenses" },
  { id: "payroll", label: "Payroll" },
  { id: "procurement", label: "Procurement" },
  { id: "fees", label: "Fee invoicing" },
  { id: "bank", label: "Bank reconciliation" },
  { id: "budget", label: "Budget control" },
  { id: "assets", label: "Assets" },
] as const;
export const DRAWABLE = ["receipts", "payments"]; // areas where the system can draw the sample from its own records
/** Smallest sample the audit method accepts for a population. Small populations are tested in full. */
export const minSample = (population: number) =>
  population <= 25 ? population : population <= 100 ? 25 : population <= 500 ? 40 : 60;
export type TestInput = {
  controlName: string;
  area: string;
  objective: string;
  procedure: string;
  population: number;
  sampleSize: number;
  tolerableExceptions: number;
  periodFrom: Date;
  periodTo: Date;
};
export function testProblem(t: TestInput): string | null {
  if (t.controlName.trim().length < 5) return "Name the control being tested.";
  if (!AREAS.some((a) => a.id === t.area)) return "Choose the area.";
  if (t.objective.trim().length < 20)
    return "State the control objective in at least 20 characters.";
  if (t.procedure.trim().length < 20)
    return "Describe the test procedure in at least 20 characters.";
  if (!Number.isInteger(t.population) || t.population < 1 || t.population > 10_000_000)
    return "The population must be a whole number of items, at least 1.";
  if (!Number.isInteger(t.sampleSize) || t.sampleSize < 1)
    return "The sample size must be a whole number, at least 1.";
  if (t.sampleSize > t.population) return "The sample cannot be larger than the population.";
  if (t.sampleSize < minSample(t.population))
    return `For a population of ${t.population} the sample must be at least ${minSample(t.population)}.`;
  if (
    !Number.isInteger(t.tolerableExceptions) ||
    t.tolerableExceptions < 0 ||
    t.tolerableExceptions > t.sampleSize
  )
    return "Tolerable exceptions must be a whole number from 0 to the sample size.";
  if (
    Number.isNaN(t.periodFrom.getTime()) ||
    Number.isNaN(t.periodTo.getTime()) ||
    t.periodTo <= t.periodFrom
  )
    return "The period must end after it starts.";
  return null;
}
export type Tally = { total: number; tested: number; passed: number; exceptions: number };
export const tally = (samples: { result: string }[]): Tally => ({
  total: samples.length,
  tested: samples.filter((s) => s.result !== "untested").length,
  passed: samples.filter((s) => s.result === "pass").length,
  exceptions: samples.filter((s) => s.result === "exception").length,
});
/** What the evidence supports. The auditor may conclude worse than this, never better. */
export function suggestConclusion(
  t: Tally,
  tolerable: number,
): "effective" | "deficient" | "ineffective" {
  if (t.exceptions <= tolerable) return "effective";
  return t.tested > 0 && t.exceptions / t.tested <= 0.2 ? "deficient" : "ineffective";
}
const ORDER = ["effective", "deficient", "ineffective"];
export function concludeProblem(i: {
  status: string;
  sampleSize: number;
  tally: Tally;
  tolerable: number;
  conclusion: string;
  note: string;
}): string | null {
  if (i.status === "concluded") return "This test is already concluded.";
  if (i.status === "cancelled") return "A cancelled test cannot be concluded.";
  if (!ORDER.includes(i.conclusion)) return "Choose a conclusion.";
  if (i.tally.total < i.sampleSize)
    return `Only ${i.tally.total} of ${i.sampleSize} sample items are listed.`;
  if (i.tally.tested < i.tally.total)
    return `${i.tally.total - i.tally.tested} sample items are still untested.`;
  if (ORDER.indexOf(i.conclusion) < ORDER.indexOf(suggestConclusion(i.tally, i.tolerable)))
    return `With ${i.tally.exceptions} exceptions against ${i.tolerable} tolerable, the control cannot be concluded as ${i.conclusion}.`;
  if (i.note.trim().length < 20) return "Write a conclusion note of at least 20 characters.";
  return null;
}
export const findingSeverity = (conclusion: string) =>
  conclusion === "ineffective" ? "critical" : "major";
/** Deterministic pick of k indexes from n (seeded), so a drawn sample can be reproduced from its seed. */
export function drawIndexes(n: number, k: number, seed: number): number[] {
  let s = seed >>> 0 || 1;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, Math.min(k, n)).sort((a, b) => a - b);
}
export const testCode = (n: number, now: Date) =>
  `FCT-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
