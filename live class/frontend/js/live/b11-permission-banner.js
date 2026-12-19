// B11-003 browser module: shows camera and microphone permission state and follows changes without a reload.
import { h, clear } from '/js/ui.js';
import { api } from '/js/api.js';
export default async function (c) {
  const el = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite' });
  let perms = [];
  const read = async name => {
    try {
      return (await navigator.permissions.query({ name })).state;
    } catch {
      return 'unsupported';
    }
  };
  async function check() {
    const [camera, microphone] = await Promise.all([read('camera'), read('microphone')]);
    const out = (
      await api.post('/api/v1/b11/permissions/report', {
        camera,
        microphone,
        sid: c?.sid,
        userAgent: navigator.userAgent,
      })
    ).result;
    clear(el);
    for (const k of ['microphone', 'camera']) {
      const a = out[k];
      if (a.severity === 'ok') continue;
      el.append(
        h(
          'div',
          { class: 'perm ' + a.severity },
          h('b', {}, a.title),
          a.steps.length
            ? h(
                'ol',
                {},
                a.steps.map(s => h('li', {}, s)),
              )
            : null,
        ),
      );
    }
    el.hidden = !el.children.length;
  }
  return {
    el,
    async start() {
      await check().catch(() => {});
      for (const name of ['camera', 'microphone'])
        try {
          const p = await navigator.permissions.query({ name });
          p.addEventListener('change', () => check().catch(() => {}));
          perms.push(p);
        } catch {}
    },
    stop() {
      perms = [];
    },
  };
}
