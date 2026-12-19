// B2 APP-008 — how an applicant wants to be contacted. Pure.
export type Topic = "status_updates" | "offers" | "reminders" | "support";
export type Prefs = {
  emailEnabled: boolean;
  smsEnabled: boolean;
  statusUpdates: boolean;
  offers: boolean;
  reminders: boolean;
};
export const DEFAULT_PREFS: Prefs = {
  emailEnabled: true,
  smsEnabled: false,
  statusUpdates: true,
  offers: true,
  reminders: true,
};

/**
 * Channels to use for a message. The portal inbox is always used (so nothing is ever lost);
 * e-mail and SMS only when the applicant allows them and the topic is switched on.
 * Offers and support replies are transactional and are always sent by e-mail unless e-mail is off.
 */
export function channelsFor(
  prefs: Prefs,
  topic: Topic,
  hasEmail: boolean,
  hasPhone: boolean,
): string[] {
  const out = ["portal"];
  const topicOn =
    topic === "support"
      ? true
      : topic === "offers"
        ? prefs.offers
        : topic === "reminders"
          ? prefs.reminders
          : prefs.statusUpdates;
  if (!topicOn && topic !== "offers") return out;
  if (prefs.emailEnabled && hasEmail) out.push("email");
  if (prefs.smsEnabled && hasPhone && topicOn) out.push("sms");
  return out;
}

export function prefsProblem(p: Prefs): string | null {
  if (!p.emailEnabled && !p.smsEnabled) return null; // allowed: the portal inbox still works
  return null;
}

export const diffPrefs = (a: Prefs, b: Prefs): string[] =>
  (Object.keys(a) as (keyof Prefs)[]).filter((k) => a[k] !== b[k]).map(String);
