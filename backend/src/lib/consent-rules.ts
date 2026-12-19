// A15 (SEC040) — consent management. Pure: decides what a person has agreed to from their consent history.
// History lives in AuditLog (CONSENT_GRANTED / CONSENT_WITHDRAWN rows), so every change is dated and attributable and
// nothing is overwritten. The latest event per purpose wins.
export type ConsentPurpose = {
  key: string;
  label: string;
  description: string;
  defaultGranted: boolean;
};

export const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  {
    key: "research_use",
    label: "Anonymised use in institutional research",
    description:
      "Lets the college include your results, pseudonymised, in research and quality exports. On unless you withdraw.",
    defaultGranted: true,
  },
  {
    key: "alumni_contact",
    label: "Contact as an alumnus",
    description:
      "Lets the college contact you after graduation about alumni and employer opportunities.",
    defaultGranted: false,
  },
  {
    key: "marketing_messages",
    label: "News and programme promotions",
    description:
      "Lets the college send promotional messages. Never used for fees, results or safety notices.",
    defaultGranted: false,
  },
] as const;

export const CONSENT_GRANTED = "CONSENT_GRANTED";
export const CONSENT_WITHDRAWN = "CONSENT_WITHDRAWN";

export type ConsentEvent = { action: string; purpose: string; createdAt: Date };
export type ConsentStateRow = ConsentPurpose & {
  granted: boolean;
  changedAt: Date | null;
  explicit: boolean;
};

export const isConsentPurpose = (k: unknown): k is string =>
  typeof k === "string" && CONSENT_PURPOSES.some((p) => p.key === k);

/** Oldest-first replay. Unknown purposes and other actions are ignored; ties keep the later row. */
export function consentState(events: ConsentEvent[]): ConsentStateRow[] {
  const ordered = events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.createdAt.getTime() - b.e.createdAt.getTime() || a.i - b.i)
    .map((x) => x.e);
  return CONSENT_PURPOSES.map((p) => {
    let last: ConsentEvent | null = null;
    for (const e of ordered)
      if (e.purpose === p.key && (e.action === CONSENT_GRANTED || e.action === CONSENT_WITHDRAWN))
        last = e;
    if (!last) return { ...p, granted: p.defaultGranted, changedAt: null, explicit: false };
    return {
      ...p,
      granted: last.action === CONSENT_GRANTED,
      changedAt: last.createdAt,
      explicit: true,
    };
  });
}

export function isGranted(state: ConsentStateRow[], purpose: string): boolean {
  return state.find((s) => s.key === purpose)?.granted ?? false;
}

export function parseConsentChange(
  body: unknown,
): { ok: true; purpose: string; granted: boolean } | { ok: false; message: string } {
  const b = (body ?? {}) as { purpose?: unknown; granted?: unknown };
  if (!isConsentPurpose(b.purpose))
    return { ok: false, message: "Choose one of the listed consent purposes." };
  if (typeof b.granted !== "boolean")
    return {
      ok: false,
      message: "Say whether you agree (granted: true) or withdraw (granted: false).",
    };
  return { ok: true, purpose: b.purpose, granted: b.granted };
}
