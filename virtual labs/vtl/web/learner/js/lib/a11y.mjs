// Accessibility helpers: live announcements, focus management and a focus trap for dialogs.
let region = null;

function liveRegion() {
  if (region && document.body.contains(region)) return region;
  region = document.createElement("div");
  region.className = "sr-only";
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.id = "live-region";
  document.body.append(region);
  return region;
}

export function announce(message) {
  const r = liveRegion();
  r.textContent = "";
  // a tick later so screen readers treat repeated messages as new
  setTimeout(() => {
    r.textContent = message;
  }, 30);
}

export function focusMain() {
  const main = document.getElementById("main");
  if (!main) return;
  main.setAttribute("tabindex", "-1");
  main.focus({ preventScroll: true });
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter(
    (el) => (!el.hidden && el.offsetParent !== null) || el === document.activeElement,
  );
}

/** Keep Tab inside `root` until the returned function is called; restores focus to the opener. */
export function trapFocus(root) {
  const opener = document.activeElement;
  const onKey = (e) => {
    if (e.key !== "Tab") return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  root.addEventListener("keydown", onKey);
  return () => {
    root.removeEventListener("keydown", onKey);
    if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus();
  };
}
