// A44 DEV019 — dependency licence review: classifies each production package's SPDX licence as allowed, needs review, denied (GPL, AGPL, non-commercial) or unknown, and passes or fails the release.
import { licenceReview } from "./a44-dev-rules.js";
import { NOT_DEPLOYED } from "./a44-dev-fs.js";
import { load } from "./dependency-inventory-service.js";
import { mustBeDev, asTableOf, type Actor } from "./a44-kit.js";

export async function review(actor: Actor) {
  mustBeDev(actor);
  const l = load();
  if (!l) return { available: false, note: NOT_DEPLOYED };
  return { available: true, ...licenceReview(l.packages) };
}
export async function table(actor: Actor) {
  const r = await review(actor);
  const rows = "flagged" in r ? r.flagged : [];
  return asTableOf(
    "dev-licences",
    "Licence review: flagged packages",
    [
      { key: "name", label: "Package" },
      { key: "version", label: "Version" },
      { key: "license", label: "Licence" },
      { key: "verdict", label: "Verdict" },
    ],
    rows as unknown as Record<string, unknown>[],
  );
}
