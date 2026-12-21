// Generated titles carry register codes ("ACL: C: Roles ...", "(A45 tools)"); people never need those.
const CODE_PREFIX = /^[A-Z]{2,6}:\s*(?:[A-Z]{1,3}:\s*)?/;
const BATCH_TAG = /\s*\(A\d{2} tools\)\s*$/i;
const GENERATED_BLURB = /^Screens for the .* features: every action the backend offers/;
export const cleanTitle = (t: string) =>
  t
    .replace(CODE_PREFIX, "")
    .replace(BATCH_TAG, "")
    .replace(/\s*\(more tools\)\s*$/i, "")
    .trim();
export const tidy = (title: string, blurb: string) => {
  const t = cleanTitle(title);
  return { title: t, blurb: GENERATED_BLURB.test(blurb) ? `Records and actions for ${t}.` : blurb };
};
