// Portal side of "Sign in with the main portal" for the Portfolio of Evidence (OpenID Connect authorization step).
// The portal keeps its access token in memory, so this page gets one from the sign-in cookie, then asks the
// API for a one-time code and sends the browser back to the Portfolio of Evidence.
(async function () {
  var q = new URLSearchParams(location.search);
  var t = document.getElementById("t"), m = document.getElementById("m");
  function stop(title, msg, link) {
    t.textContent = title; m.textContent = msg;
    if (link) { document.getElementById("a").hidden = false; document.getElementById("l").href = link; }
  }
  try {
    var r = await fetch("/api/auth/refresh", { method: "POST", headers: { "X-Requested-With": "mau" }, credentials: "same-origin" });
    var tok = r.ok ? (await r.json()).token : null;
    if (!tok) return stop("Please sign in first", "Sign in to the portal, then open Portfolio of Evidence again.", "/login");
    var keys = ["response_type", "client_id", "redirect_uri", "scope", "state", "nonce", "code_challenge", "code_challenge_method"];
    var body = {};
    keys.forEach(function (k) { if (q.get(k)) body[k] = q.get(k); });
    var res = await fetch("/api/sync/poe/oidc/authorize", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(body),
    });
    var j = await res.json().catch(function () { return {}; });
    if (j.redirectTo) return location.replace(j.redirectTo);
    stop("Portfolio of Evidence could not be opened", j.message || "This sign-in request is not valid.");
  } catch (e) {
    stop("Portfolio of Evidence could not be opened", "The portal could not be reached. Try again in a moment.");
  }
})();
