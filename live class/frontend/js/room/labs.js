// "Virtual labs" tab: the trainer presents the labs to the room; everybody opens them (in their own window, or in a panel over the room when LC_LAB_FRAME=1),
// signed in through the portal with their own one-time link. To demonstrate, the trainer also shares the browser tab.
import { h, mount } from '../core/dom.js';
import { toast } from '../ui/toast.js';

export default function labs(c) {
  const S = `/api/v1/sessions/${c.sid}/lab`;
  const box = h('div', { class: 'stack' });
  let state = { open: false, by: null, configured: true };
  let overlay = null;

  function closeOverlay() {
    overlay?.remove();
    overlay = null;
  }
  async function openHere() {
    // open the window now (a click is required), fill it in once the sign-in link arrives
    const win = state.frame ? null : window.open('', '_blank');
    try {
      const { url } = await c.api.post(`${S}/launch`, {});
      if (win) {
        win.opener = null;
        win.location.href = url;
        return;
      }
      closeOverlay();
      const frame = h('iframe', {
        src: url,
        title: 'Virtual labs',
        allow: 'fullscreen; clipboard-read; clipboard-write',
        style: { flex: '1', width: '100%', border: '0', background: '#fff' },
      });
      overlay = h(
        'div',
        {
          role: 'dialog',
          'aria-label': 'Virtual labs',
          style: { position: 'fixed', inset: '0', zIndex: '60', display: 'flex', flexDirection: 'column', background: '#fff' },
        },
        h(
          'div',
          { style: { display: 'flex', gap: '8px', padding: '8px', alignItems: 'center', background: '#12303f', color: '#fff' } },
          h('strong', { style: { flex: '1' } }, 'Virtual labs'),
          h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Back to the class'),
        ),
        frame,
      );
      document.body.append(overlay);
    } catch (e) {
      win?.close();
      toast(e.plain || 'The labs could not be opened.', { tone: 'error' });
    }
  }
  async function act(path) {
    try {
      state = { ...state, ...(await c.api.post(`${S}/${path}`, {})) };
      draw();
    } catch (e) {
      toast(e.plain || 'That did not work.', { tone: 'error' });
    }
  }
  function draw() {
    const kids = [];
    if (!state.configured) {
      kids.push(h('p', { class: 'muted' }, 'Virtual labs have not been switched on for this Live Class yet.'));
    } else {
      kids.push(
        h(
          'p',
          {},
          state.open
            ? `${state.by || 'The trainer'} has opened the virtual labs for this class.`
            : c.isStaff
              ? 'Open the virtual labs for the class, then share the labs window to demonstrate.'
              : 'The trainer has not opened the virtual labs yet. You can still open them yourself.',
        ),
        h('button', { class: 'btn primary', type: 'button', onclick: openHere }, 'Open the virtual labs'),
      );
      if (c.isStaff)
        kids.push(
          state.open
            ? h('button', { class: 'btn', type: 'button', onclick: () => act('close') }, 'Close for the class')
            : h('button', { class: 'btn', type: 'button', onclick: () => act('present') }, 'Tell the class the labs are open'),
        );
    }
    mount(box, h('div', { class: 'stack' }, ...kids));
  }
  c.on('lab.state', d => {
    state = { ...state, open: d.open, by: d.by };
    draw();
    if (d.open && !c.isStaff) toast(`${d.by || 'The trainer'} opened the virtual labs. Open the “Virtual labs” tab to join.`);
  });
  c.api
    .get(S)
    .then(s => {
      state = s;
      draw();
    })
    .catch(() => draw());
  draw();
  return { id: 'labs', title: 'Virtual labs', el: box };
}
