import { h } from "../lib/dom.mjs";
import { emptyState } from "../components/ui.mjs";

export const title = "Not found";
export function render() {
  return h(
    "div",
    { class: "page narrow" },
    emptyState({
      iconName: "compass",
      title: "That page does not exist",
      body: "The link may be old, or the feature may not be available to your account.",
      action: h("a", { class: "btn primary", href: "#/" }, "Back to the dashboard"),
    }),
  );
}
