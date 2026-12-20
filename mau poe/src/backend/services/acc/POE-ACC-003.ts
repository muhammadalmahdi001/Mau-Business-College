import { defineService } from "../../core/service";
export interface FieldError {
  fieldId: string;
  fieldLabel: string;
  message: string;
  displayedAs: { text: boolean; icon: boolean; colourOnly: boolean };
  programmaticLink: "aria-describedby" | "aria-errormessage" | "none";
  liveRegion: "assertive" | "polite" | "none";
  focusMovedToFirst?: boolean;
}
const VAGUE =
  /^(invalid|error|wrong|bad|failed|incorrect|not valid|invalid (input|value|entry))\.?$/i;
/** Accessible error-message rules: message is specific and actionable, names the field, is conveyed by text (not colour alone), is linked to its field programmatically, is announced (live region), and focus goes to the first error after a failed submit. Also rewrites vague messages into a better pattern using the field label. */
export default defineService<
  { errors: FieldError[] },
  {
    passed: boolean;
    results: Array<{ fieldId: string; problems: string[]; suggestion?: string }>;
    summaryMessage: string;
  }
>(
  { code: "POE-ACC-003", name: "Support accessible error messages", roles: "any" },
  ({ errors }) => {
    const results = errors.map((e) => {
      const p: string[] = [];
      const m = e.message.trim();
      if (!m) p.push("message is empty");
      else if (VAGUE.test(m) || m.length < 8) p.push("message is too vague to act on");
      else if (!new RegExp(e.fieldLabel.split(/\s+/)[0], "i").test(m) && m.split(/\s+/).length < 4)
        p.push("message does not say what to fix");
      if (e.displayedAs.colourOnly || (!e.displayedAs.text && !e.displayedAs.icon))
        p.push("error is shown by colour alone");
      if (!e.displayedAs.text) p.push("error has no text");
      if (e.programmaticLink === "none")
        p.push("error is not linked to its field (aria-describedby or aria-errormessage)");
      if (e.liveRegion === "none")
        p.push('error is not announced to screen readers (role="alert" or aria-live)');
      return {
        fieldId: e.fieldId,
        problems: p,
        suggestion:
          VAGUE.test(m) || m.length < 8
            ? `${e.fieldLabel}: say what is wrong and how to fix it, e.g. "${e.fieldLabel} must be ... (you entered ...)"`
            : undefined,
      };
    });
    const first = errors[0];
    if (errors.length > 1 && !errors.some((e) => e.focusMovedToFirst))
      results.push({
        fieldId: first?.fieldId ?? "",
        problems: [
          "focus is not moved to the first error (or an error summary) after a failed submit",
        ],
        suggestion: undefined,
      });
    return {
      passed: results.every((r) => !r.problems.length),
      results,
      summaryMessage: errors.length
        ? `There ${errors.length === 1 ? "is 1 problem" : `are ${errors.length} problems`} with your submission: ${errors.map((e) => e.fieldLabel).join(", ")}.`
        : "",
    };
  },
);
