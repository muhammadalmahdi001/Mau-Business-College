// B3 ADS-013 — pure rules that score how likely two applications are from the same person.
export type AppLite = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  kcseIndex: string | null;
  programmeId: string;
  createdAt: Date;
};
export type Signal = {
  key: "email" | "phone" | "kcse" | "name_exact" | "name_close" | "same_programme";
  points: number;
  text: string;
};

export const OPEN_THRESHOLD = 50;

export const normEmail = (e: string) => {
  const [local, domain = ""] = e.trim().toLowerCase().split("@");
  const base =
    domain === "gmail.com" || domain === "googlemail.com"
      ? local.split("+")[0].replace(/\./g, "")
      : local.split("+")[0];
  return `${base}@${domain === "googlemail.com" ? "gmail.com" : domain}`;
};
export const normPhone = (p: string) => p.replace(/\D/g, "").slice(-9);
export const normKcse = (k: string | null) => (k ? k.replace(/[^0-9a-z]/gi, "").toLowerCase() : "");
export const nameTokens = (n: string) =>
  n
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .sort();

export function nameSimilarity(a: string, b: string): number {
  const x = new Set(nameTokens(a));
  const y = new Set(nameTokens(b));
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter((t) => y.has(t)).length;
  return shared / new Set([...x, ...y]).size;
}

export function scorePair(a: AppLite, b: AppLite): { score: number; signals: Signal[] } {
  const signals: Signal[] = [];
  if (a.email && b.email && normEmail(a.email) === normEmail(b.email))
    signals.push({
      key: "email",
      points: 40,
      text: "Same e-mail address (ignoring dots and plus tags)",
    });
  if (normPhone(a.phone).length >= 9 && normPhone(a.phone) === normPhone(b.phone))
    signals.push({ key: "phone", points: 30, text: "Same phone number" });
  if (normKcse(a.kcseIndex) && normKcse(a.kcseIndex) === normKcse(b.kcseIndex))
    signals.push({ key: "kcse", points: 35, text: "Same KCSE index number" });
  const sim = nameSimilarity(a.fullName, b.fullName);
  if (sim === 1) signals.push({ key: "name_exact", points: 25, text: "Same name" });
  else if (sim >= 0.6) signals.push({ key: "name_close", points: 12, text: "Very similar name" });
  if (signals.length && a.programmeId === b.programmeId)
    signals.push({ key: "same_programme", points: 5, text: "Applied to the same programme" });
  return {
    score: Math.min(
      100,
      signals.reduce((s, x) => s + x.points, 0),
    ),
    signals,
  };
}

/** Group applications that share a blocking key so only plausible pairs are scored. */
export function candidatePairs(apps: AppLite[]): [AppLite, AppLite][] {
  const blocks = new Map<string, AppLite[]>();
  const put = (k: string, a: AppLite) => {
    if (k) blocks.set(k, [...(blocks.get(k) ?? []), a]);
  };
  for (const a of apps) {
    put(`e:${normEmail(a.email)}`, a);
    put(normPhone(a.phone).length >= 9 ? `p:${normPhone(a.phone)}` : "", a);
    put(normKcse(a.kcseIndex) ? `k:${normKcse(a.kcseIndex)}` : "", a);
    put(`n:${nameTokens(a.fullName).join(" ")}`, a);
  }
  const seen = new Set<string>();
  const out: [AppLite, AppLite][] = [];
  for (const group of blocks.values()) {
    if (group.length < 2 || group.length > 25) continue;
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        const [x, y] = group[i].id < group[j].id ? [group[i], group[j]] : [group[j], group[i]];
        const k = `${x.id}|${y.id}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push([x, y]);
        }
      }
  }
  return out;
}

export const confidence = (score: number): "very_likely" | "likely" | "possible" =>
  score >= 80 ? "very_likely" : score >= 65 ? "likely" : "possible";

export function decisionProblem(status: string, to: string, note: string): string | null {
  if (status !== "open") return "This case was already decided.";
  if (to !== "merged" && to !== "dismissed") return "Choose merge or dismiss.";
  if (note.trim().length < 10)
    return "Say why (at least 10 characters). It is kept in the audit trail.";
  return null;
}
