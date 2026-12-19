// First-run tour: highlights a few controls and explains them. Skippable and re-runnable.
import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";

const STEPS = [
  {
    sel: "#sidebar",
    title: "Everything lives here",
    body: "Labs hold the 400 practice features. Tracks put them in a sensible order. Tasks are set by your trainer.",
  },
  {
    sel: ".search-trigger",
    title: "Find anything fast",
    body: "Press Ctrl+K (or ⌘K) to jump to any feature, track or page. Try typing a feature code such as IPL-003.",
  },
  {
    sel: ".timer-pill",
    title: "Track your study time",
    body: "Start the timer when you sit down to practise. It counts toward your weekly study goal.",
  },
  {
    sel: 'a[data-nav="review"]',
    title: "Remember what you learn",
    body: "After you run a feature it joins your spaced-review queue, so you revisit it just before you would forget it.",
  },
  {
    sel: 'a[data-nav="journal"]',
    title: "Write it down",
    body: "Notes support Markdown and can be attached to a feature or to a particular run.",
  },
];

export function startTour() {
  let i = 0;
  let card = null;
  let hl = null;
  const clean = () => {
    hl?.classList.remove("tour-hl");
    card?.remove();
    hl = card = null;
  };
  const finish = async () => {
    clean();
    document.removeEventListener("keydown", onKey, true);
    try {
      const r = await api.saveProfile({ welcomed: true });
      app.set({ profile: r.profile });
    } catch {
      /* not critical */
    }
  };
  const onKey = (e) => {
    if (e.key === "Escape") finish();
  };
  function show() {
    clean();
    const step = STEPS[i];
    const target = document.querySelector(step.sel);
    if (!target || target.offsetParent === null) {
      if (i < STEPS.length - 1) {
        i++;
        show();
      } else finish();
      return;
    }
    hl = target;
    hl.classList.add("tour-hl");
    const r = target.getBoundingClientRect();
    card = h(
      "div",
      { class: "tour-card", role: "dialog", "aria-label": "Tour", "aria-live": "polite" },
      h("h3", null, step.title),
      h("p", { class: "mt-2" }, step.body),
      h(
        "div",
        { class: "row between" },
        h("span", { class: "small mut" }, `${i + 1} of ${STEPS.length}`),
        h(
          "div",
          { class: "row gap-2" },
          h("button", { class: "btn sm ghost", onClick: finish }, "Skip"),
          h(
            "button",
            {
              class: "btn sm primary",
              onClick: () => {
                if (i < STEPS.length - 1) {
                  i++;
                  show();
                } else finish();
              },
            },
            i === STEPS.length - 1 ? "Done" : "Next",
          ),
        ),
      ),
    );
    document.body.append(card);
    const w = card.offsetWidth;
    const hgt = card.offsetHeight;
    const left = Math.min(
      window.innerWidth - w - 12,
      Math.max(12, r.right + 14 < window.innerWidth - w ? r.right + 14 : r.left),
    );
    const top = Math.min(
      window.innerHeight - hgt - 12,
      Math.max(12, r.right + 14 < window.innerWidth - w ? r.top : r.bottom + 12),
    );
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    card.querySelector(".btn.primary").focus();
  }
  document.addEventListener("keydown", onKey, true);
  show();
}
