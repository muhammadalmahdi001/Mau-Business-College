// "Open Portfolio of Evidence" link target: asks the portal where the Portfolio of Evidence is and starts single sign-on.
(async function () {
  var m = document.getElementById("m"), t = document.getElementById("t");
  try {
    var r = await fetch("/api/auth/refresh", { method: "POST", headers: { "X-Requested-With": "mau" }, credentials: "same-origin" });
    var tok = r.ok ? (await r.json()).token : null;
    if (!tok) { t.textContent = "Please sign in first"; m.textContent = "Sign in to the portal, then open Portfolio of Evidence again."; return; }
    var c = await (await fetch("/api/sync/poe/config", { headers: { Authorization: "Bearer " + tok } })).json();
    if (c.launchUrl) return location.replace(c.launchUrl);
    t.textContent = "Portfolio of Evidence is not available"; m.textContent = c.enabled === false && c.role ? "Portfolio of Evidence has not been switched on yet." : "Your account does not have Portfolio of Evidence access.";
  } catch (e) { t.textContent = "Portfolio of Evidence could not be opened"; m.textContent = "Try again in a moment."; }
})();
