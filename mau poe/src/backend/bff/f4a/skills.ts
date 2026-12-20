import { daysBetween, pct, type Ctx } from "../dash-kit";
import * as L from "../learner";
import { loadWorld } from "./events";

/* ------------------------------------------------------------------------------------------------
 * Skills map: for every criterion, how much evidence stands behind it, of what kind, and how recent
 * it is. It answers "where am I strong, where am I thin, what should I do next", using only the
 * learner's own evidence. It is guidance, not a judgement of competence.
 * ---------------------------------------------------------------------------------------------- */

const STALE_DAYS = 45;
type Kind = "image" | "video" | "audio" | "document";

export function skills(c: Ctx) {
  const w = loadWorld(c);
  const by = L.evidenceByCriterion(w.facts);

  const units = w.units.map((u) => {
    const criteria = u.criteria.map((k) => {
      const list = (by.get(k.id) ?? []).filter((e) => L.LIVE.has(e.status));
      const kinds = new Set<Kind>(list.map((e) => L.KIND(e.mime)));
      const dates = list
        .map((e) => e.submittedAt ?? e.collectedAt)
        .filter(Boolean)
        .sort();
      const last = dates.length ? dates[dates.length - 1].slice(0, 10) : null;
      const daysSince = last ? daysBetween(last, w.today) : null;
      const accepted = list.filter((e) => e.status === "accepted").length;
      return {
        id: k.id,
        code: k.code,
        text: k.text,
        required: k.required,
        status: k.status,
        evidence: { total: list.length, accepted, waiting: list.length - accepted },
        kinds: [...kinds],
        single: list.length > 0 && kinds.size === 1 && list.length === 1,
        thin: k.status !== "missing" && list.length === 1,
        lastOn: last,
        daysSince,
        stale: daysSince !== null && daysSince > STALE_DAYS && k.status !== "covered",
      };
    });
    return {
      id: u.id,
      code: u.code,
      title: u.title,
      pct: u.pct,
      waitingPct: pct(u.waiting, u.total),
      counts: { total: u.total, covered: u.covered, waiting: u.waiting, missing: u.missing },
      criteria,
    };
  });

  const strongest =
    [...units].filter((u) => u.counts.total > 0).sort((a, b) => b.pct - a.pct)[0] ?? null;
  const weakest =
    [...units].filter((u) => u.counts.total > 0).sort((a, b) => a.pct - b.pct)[0] ?? null;

  // Recommended next criteria: mandatory ones with nothing yet, then ones whose only evidence is stale or a single item.
  const flat = units.flatMap((u) =>
    u.criteria.map((k) => ({ ...k, unitId: u.id, unitCode: u.code })),
  );
  const reasonOf = (k: (typeof flat)[number]): "missing" | "stale" | "thin" | null =>
    k.status === "missing"
      ? "missing"
      : k.stale
        ? "stale"
        : k.thin && k.status !== "covered"
          ? "thin"
          : null;
  const rank = { missing: 0, stale: 1, thin: 2 } as const;
  const recommended = flat
    .map((k) => ({ k, reason: reasonOf(k) }))
    .filter(
      (x): x is { k: (typeof flat)[number]; reason: "missing" | "stale" | "thin" } =>
        x.reason !== null,
    )
    .sort((a, b) => rank[a.reason] - rank[b.reason] || Number(b.k.required) - Number(a.k.required))
    .slice(0, 6)
    .map(({ k, reason }) => ({
      criterionId: k.id,
      code: k.code,
      text: k.text,
      unitId: k.unitId,
      unitCode: k.unitCode,
      required: k.required,
      reason,
      daysSince: k.daysSince,
    }));

  const kindTotals = (["image", "video", "audio", "document"] as Kind[]).map((kind) => ({
    kind,
    count: w.facts.evidence.filter((e) => L.LIVE.has(e.status) && L.KIND(e.mime) === kind).length,
  }));

  return {
    portfolio: { id: w.portfolio.id, state: w.portfolio.state },
    units,
    strongest: strongest
      ? { id: strongest.id, code: strongest.code, title: strongest.title, pct: strongest.pct }
      : null,
    weakest:
      weakest && weakest !== strongest
        ? { id: weakest.id, code: weakest.code, title: weakest.title, pct: weakest.pct }
        : null,
    recommended,
    kindTotals,
    stats: {
      criteria: flat.length,
      thin: flat.filter((k) => k.thin && k.status !== "covered").length,
      stale: flat.filter((k) => k.stale).length,
      singleKind: flat.filter((k) => k.single).length,
    },
    staleAfterDays: STALE_DAYS,
    radar: units.map((u) => ({
      id: u.id,
      code: u.code,
      title: u.title,
      covered: u.pct,
      waiting: u.pct + u.waitingPct > 100 ? 100 : u.pct + u.waitingPct,
    })),
  };
}
