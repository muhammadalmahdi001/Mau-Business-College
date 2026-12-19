// B9-134 client: scans the visible screen for common accessibility faults and reports counts per screen name.
export const scan = (root = document) => {
  const q = s => [...root.querySelectorAll(s)];
  const name = el =>
    (
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      el.textContent ||
      el.title ||
      ''
    ).trim();
  const h = q('h1,h2,h3,h4,h5,h6').map(x => +x.tagName[1]);
  let skips = 0;
  for (let i = 1; i < h.length; i++) if (h[i] - h[i - 1] > 1) skips++;
  const small = q('button,a[href],input,select,textarea,[role=button]').filter(e => {
    const r = e.getBoundingClientRect();
    return r.width && r.height && (r.width < 24 || r.height < 24);
  }).length;
  return {
    imgNoAlt: q('img:not([alt])').length,
    buttonNoName: q('button,[role=button],a[href]').filter(
      e => !name(e) && !e.querySelector('img[alt]:not([alt=""])'),
    ).length,
    inputNoLabel: q('input:not([type=hidden]):not([type=submit]),select,textarea').filter(
      e => !e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby'),
    ).length,
    positiveTabindex: q('[tabindex]').filter(e => +e.getAttribute('tabindex') > 0).length,
    noMainLandmark: q('main,[role=main]').length ? 0 : 1,
    headingSkips: skips,
    noLangAttr: document.documentElement.lang ? 0 : 1,
    tinyTouchTargets: small,
  };
};
export default async function ({ api }) {
  if (window.__lcB9?.a11y) return;
  let t = null;
  const send = async () => {
    const screen = (location.hash || '#home').slice(1).split(/[/?]/)[0] || 'home';
    try {
      await fetch('/api/v1/b9/cap/a11y', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + api.token, 'content-type': 'application/json' },
        body: JSON.stringify({ screen, counts: scan() }),
      });
    } catch {}
  };
  const later = () => {
    clearTimeout(t);
    t = setTimeout(send, 2500);
  };
  window.addEventListener('hashchange', later);
  later();
  window.__lcB9 = Object.assign(window.__lcB9 || {}, { a11y: { scan, send } });
}
