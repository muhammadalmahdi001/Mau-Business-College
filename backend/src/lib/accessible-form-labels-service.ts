// A42 ACC005 — accessible form labels. Source audit for inputs, selects and textareas with no label, aria-label or aria-labelledby (a placeholder alone is not a label), counted by page so the worst forms are fixed first.
import { sourceAudit, mustViewA11y, type Actor, type SourceOpts } from "./a42-kit.js";
export const audit = (actor: Actor, o: SourceOpts = {}) => {
  mustViewA11y(actor);
  return sourceAudit("labels", o);
};
