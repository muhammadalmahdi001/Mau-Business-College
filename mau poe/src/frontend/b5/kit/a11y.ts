/** Announces a message to screen readers through a single polite live region that the console mounts once. */
export function announce(msg: string): void {
  if (typeof document === "undefined") return;
  let el = document.getElementById("poe-live");
  if (!el) {
    el = document.createElement("div");
    el.id = "poe-live";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden";
    document.body.appendChild(el);
  }
  el.textContent = "";
  setTimeout(() => {
    if (el) el.textContent = msg;
  }, 30);
}
