// The class tools tab. Trainers get Pick a student, Groups, Class pulse, Questions and Summary; learners get the class summary and homework.
// Background helpers that belong in the room (device report, captions, focus, reconnect banners...) are started quietly,
// without any list of "features" being shown to the person.
import { h } from '../core/dom.js';
import { lt } from '../learn/i18n.js';
import classTools from '../tools/class-tools.js';

export default function smart(c) {
  const liveHost = h('div', { class: 'stack', 'aria-label': lt('Live tools') });
  const tools = classTools(c);
  let loaded = false;

  async function mountLive() {
    try {
      const cat = await c.api.get(`/api/v1/b3/catalog?sid=${c.sid}`);
      const paths = [...new Set(cat.features.filter(f => f.live && f.scope !== 'global').map(f => f.live))];
      for (const p of paths) {
        try {
          const mod = await import('/js/' + p);
          const out = await mod.default(c);
          const node = out?.nodeType ? out : out?.el;
          if (node) liveHost.append(node);
        } catch (e) {
          console.warn('live module failed', p, e.message);
        }
      }
    } catch (e) {
      console.warn('live modules unavailable', e.message);
    }
  }
  return {
    id: 'more',
    title: c.isStaff ? lt('Teaching tools') : lt('Class notes'),
    el: h('div', { class: 'stack' }, tools.el, liveHost),
    start: () => {},
    shown: () => {
      if (loaded) return;
      loaded = true;
      mountLive();
    },
  };
}
