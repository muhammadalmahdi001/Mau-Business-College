// B8-117 client: data-theme / data-motion / data-contrast on <html>.
export default async function ({ api }) {
  if (!document.getElementById('b8-theme-style')) {
    const st = document.createElement('style');
    st.id = 'b8-theme-style';
    st.textContent =
      '[data-theme=dark]{color-scheme:dark}[data-theme=dark] body{background:#111;color:#eee}[data-theme=dark] a{color:#8cf}[data-motion=reduce] *{animation:none!important;transition:none!important}[data-contrast=more] button,[data-contrast=more] input{outline:2px solid currentColor}';
    document.head.append(st);
  }
  let pref = 'auto';
  try {
    pref = (await api.get('/api/v1/b8/browser/theme')).result.theme;
  } catch {}
  const mq = q => window.matchMedia(q).matches;
  const root = document.documentElement;
  const apply = () => {
    root.dataset.theme = pref === 'auto' ? (mq('(prefers-color-scheme: dark)') ? 'dark' : 'light') : pref;
    root.dataset.motion = mq('(prefers-reduced-motion: reduce)') ? 'reduce' : 'full';
    root.dataset.contrast = mq('(prefers-contrast: more)') ? 'more' : 'normal';
  };
  for (const q of [
    '(prefers-color-scheme: dark)',
    '(prefers-reduced-motion: reduce)',
    '(prefers-contrast: more)',
  ])
    window.matchMedia(q).addEventListener('change', apply);
  window.__lcB8 = Object.assign(window.__lcB8 || {}, {
    theme: {
      apply,
      set: v => {
        pref = v;
        apply();
      },
    },
  });
  apply();
}
