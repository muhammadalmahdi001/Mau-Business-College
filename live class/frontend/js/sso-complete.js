// B10-025 client: swaps the one-time code in the page address for the session token, stores it like a normal sign-in and opens the app.
const raw = location.hash.slice(1);
const flow = raw.startsWith('sso.') ? 'sso' : 'oidc';
const code = flow === 'sso' ? raw.slice(4) : raw;
const m = document.getElementById('m');
(async () => {
  try {
    const r = await fetch(`/api/v1/auth/${flow}/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const j = await r.json();
    if (!r.ok || !j.token) throw new Error(j.error || 'failed');
    try {
      localStorage.setItem('lc_token', j.token);
    } catch {}
    history.replaceState(null, '', location.pathname);
    location.replace('/');
  } catch (e) {
    m.textContent = 'Sign-in could not be completed (' + e.message + '). Please go back and try again.';
  }
})();
