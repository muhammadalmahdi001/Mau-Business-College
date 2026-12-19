// B3 DIR-026 — pure rules for describing a change to approval thresholds.
export type BandSnapshot = {
  order: number;
  name: string;
  minAmount: number | null;
  maxAmount: number | null;
};
export type BandChange = {
  order: number;
  name: string;
  kind: "added" | "removed" | "changed";
  from: string;
  to: string;
};

export function bandText(
  b: Pick<BandSnapshot, "minAmount" | "maxAmount"> | undefined,
  unit = "",
): string {
  if (!b) return "not in this version";
  const u = unit ? ` ${unit}` : "";
  const fmt = (n: number) => n.toLocaleString("en-KE");
  if (b.minAmount === null && b.maxAmount === null) return "every amount";
  if (b.minAmount !== null && b.maxAmount === null) return `${fmt(b.minAmount)}${u} and above`;
  if (b.minAmount === null && b.maxAmount !== null) return `up to ${fmt(b.maxAmount)}${u}`;
  return `${fmt(b.minAmount as number)}${u} to ${fmt(b.maxAmount as number)}${u}`;
}

/** Compare two band lists by stage order and say, in plain words, what moved. */
export function diffBands(before: BandSnapshot[], after: BandSnapshot[], unit = ""): BandChange[] {
  const out: BandChange[] = [];
  const orders = [...new Set([...before.map((b) => b.order), ...after.map((b) => b.order)])].sort(
    (a, b) => a - b,
  );
  for (const order of orders) {
    const a = before.find((b) => b.order === order);
    const b = after.find((x) => x.order === order);
    if (a && !b)
      out.push({ order, name: a.name, kind: "removed", from: bandText(a, unit), to: "removed" });
    else if (!a && b)
      out.push({ order, name: b.name, kind: "added", from: "not present", to: bandText(b, unit) });
    else if (a && b && (a.minAmount !== b.minAmount || a.maxAmount !== b.maxAmount)) {
      out.push({
        order,
        name: b.name,
        kind: "changed",
        from: bandText(a, unit),
        to: bandText(b, unit),
      });
    }
  }
  return out;
}

export const isWidening = (a: BandSnapshot | undefined, b: BandSnapshot | undefined): boolean => {
  if (!a || !b) return false;
  const aMax = a.maxAmount === null ? Infinity : a.maxAmount;
  const bMax = b.maxAmount === null ? Infinity : b.maxAmount;
  return bMax > aMax;
};

/** A change that lets lower-level approvers decide larger amounts deserves a second look. */
export function riskNote(before: BandSnapshot[], after: BandSnapshot[]): string | null {
  const wider = after.filter((b) =>
    isWidening(
      before.find((x) => x.order === b.order),
      b,
    ),
  );
  if (!wider.length) return null;
  return `Raised the ceiling at ${wider.map((w) => `"${w.name}"`).join(", ")}: those approvers can now decide larger amounts.`;
}

export const CAPABILITY_DENIAL_LABELS: Record<string, string> = {
  "workflow.thresholds.edit": "Change approval thresholds",
  "workflow.reverse": "Reverse an approved request",
  "workflow.cancel_any": "Cancel any request",
};
