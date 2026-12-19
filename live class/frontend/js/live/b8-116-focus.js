// B8-116 client: toggle a stage-only layout.
export default async function (c) {
  const st = document.createElement('style');
  st.id = 'b8-focus-style';
  st.textContent = '.b8-focus .room > :not(:first-child){display:none!important}';
  document.head.append(st);
  const say = m => {
    const l = document.getElementById('live');
    if (l) l.textContent = m;
  };
  const apply = on => {
    document.body.classList.toggle('b8-focus', on);
    say(on ? 'Stage-only layout on' : 'Stage-only layout off');
  };
  let on = false;
  try {
    on = !!(await c.api.get('/api/v1/b8/browser/focus')).result.on;
  } catch {}
  if (on) apply(true);
  const key = async e => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.key.toLowerCase() !== 'f') return;
    e.preventDefault();
    on = !on;
    apply(on);
    try {
      await c.api.put('/api/v1/b8/browser/focus', { on });
    } catch {}
  };
  window.addEventListener('keydown', key);
  return {
    stop() {
      window.removeEventListener('keydown', key);
      document.body.classList.remove('b8-focus');
      st.remove();
    },
  };
}
