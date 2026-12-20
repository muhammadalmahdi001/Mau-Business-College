// B11-037/038/039/041/045/046/047 browser module: scans the page for keyboard and label problems, applies suggested labels, runs the announcer queue and the text-size and troubleshooting helpers.
import { h, toast } from '/js/ui.js';
import { api } from '/js/api.js';
import { Announcer } from '/js/shared/a11y.js';
export default async function (c) {
  const el = h('div', { class: 'card', 'aria-label': 'Accessibility' }),
    region = document.getElementById('live');
  const ann = new Announcer();
  let cat = {},
    timers = [],
    lang = 'en';
  const screen = () => (location.hash || '#/').split('?')[0].slice(0, 80);
  const nodeOf = (n, i) => {
    const cs = getComputedStyle(n),
      r = n.getBoundingClientRect();
    const lab = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : n.closest('label');
    return {
      ref: i,
      tag: n.tagName.toLowerCase(),
      role: n.getAttribute('role'),
      type: n.getAttribute('type'),
      href: n.getAttribute('href'),
      id: n.id || n.className?.toString().slice(0, 40),
      text: n.textContent?.slice(0, 80),
      ariaLabel: n.getAttribute('aria-label'),
      labelledby: n.getAttribute('aria-labelledby'),
      alt: n.getAttribute('alt'),
      imgAlt: n.querySelector?.('img')?.getAttribute('alt') ?? null,
      labelText: lab?.textContent,
      title: n.getAttribute('title'),
      placeholder: n.getAttribute('placeholder'),
      value: n.value,
      tabindex: n.hasAttribute('tabindex') ? +n.getAttribute('tabindex') : undefined,
      hidden: cs.display === 'none' || cs.visibility === 'hidden' || n.closest('[hidden]') !== null,
      disabled: n.disabled,
      hasClickHandler: !!n.onclick,
      outlineNone: cs.outlineStyle === 'none' && cs.boxShadow === 'none',
      focusStyle: false,
      contentEditable: n.isContentEditable,
      nearText: n.parentElement?.textContent?.slice(0, 50),
      rect: { x: r.x, y: r.y + scrollY },
    };
  };
  async function scan() {
    const els = [
      ...document.querySelectorAll('a,button,input,select,textarea,summary,[role],[tabindex],[onclick]'),
    ].slice(0, 700);
    const nodes = els.map(nodeOf);
    const byId = {};
    for (const n of document.querySelectorAll('[id]')) byId[n.id] = { text: n.textContent };
    const nm = (await api.post('/api/v1/b11/a11y/names', { screen: screen(), nodes, byId })).result;
    for (const m of nm.missing) if (m.suggestion) els[m.ref]?.setAttribute('aria-label', m.suggestion);
    await api.post('/api/v1/b11/a11y/keyboard', { screen: screen(), nodes });
  }
  const say = (event, key) => {
    const x = cat[event];
    if (!x) return;
    if (ann.push(x[lang] || x.en, { level: x.level, key: key || event })) pump();
  };
  const pump = () => {
    const n = ann.next();
    if (n && region) {
      region.setAttribute('aria-live', n.level);
      region.textContent = '';
      setTimeout(() => {
        region.textContent = n.text;
      }, 30);
    }
    if (ann.pending) setTimeout(pump, 900);
  };
  for (const [ev, k] of [
    ['session.state', null],
    ['poll.opened', 'poll.opened'],
    ['quiz.opened', 'quiz.opened'],
    ['screenshare.state', null],
    ['media.forceMute', 'muted.by.trainer'],
  ])
    c?.on?.(ev, d => {
      if (ev === 'session.state') say('session.' + d.status);
      else if (ev === 'screenshare.state') say(d.active ? 'share.started' : 'share.stopped');
      else say(k);
    });
  const apply = s => {
    document.documentElement.style.fontSize = s * 100 + '%';
  };
  el.append(
    h(
      'button',
      {
        'aria-label': 'Smaller text',
        onclick: async () => apply((await api.put('/api/v1/b11/a11y/text-size', { step: -1 })).result.scale),
      },
      'A−',
    ),
    h(
      'button',
      {
        'aria-label': 'Larger text',
        onclick: async () => apply((await api.put('/api/v1/b11/a11y/text-size', { step: 1 })).result.scale),
      },
      'A+',
    ),
  );
  return {
    el,
    async start() {
      try {
        cat = Object.fromEntries(
          (await api.get('/api/v1/b11/a11y/announcements')).result.rows.map(r => [r.event, r]),
        );
        apply((await api.get('/api/v1/b11/a11y/text-size')).result.scale);
      } catch {}
      setTimeout(() => scan().catch(() => {}), 1500);
      timers.push(setInterval(() => scan().catch(() => {}), 60000));
    },
    stop() {
      timers.forEach(clearInterval);
    },
  };
}
