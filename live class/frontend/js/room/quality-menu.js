// "Video & sound" menu in the control bar: each person chooses how much video they receive and send, and how strongly the
// microphone is cleaned. Nothing here changes what anyone else sees or hears except the sender's own upload size.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { lt } from '../learn/i18n.js';
import { HEIGHTS, mbPerHour } from '../shared/video-quality.js';

export function qualityMenu(c) {
  const M = () => c.shared.media;
  const wrap = h('div', { class: 'menu-wrap quality-wrap' });
  const btn = h('button', {
    type: 'button',
    class: 'btn btn-secondary',
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    title: lt('Video and sound quality'),
  });
  btn.append(icon('wifi'), h('span', {}, lt('Quality')));
  let pop = null,
    timer = null;

  const opts = (withAuto = true) => [
    withAuto ? h('option', { value: 'auto' }, lt('Auto (recommended)')) : null,
    ...HEIGHTS.map(x => h('option', { value: String(x) }, `${x}p · about ${mbPerHour(x)} MB/hour`)),
  ];
  function open() {
    const m = M();
    if (!m?.qualityInfo) return;
    const info = m.qualityInfo();
    const recv = h(
      'select',
      { 'aria-label': lt('Quality I receive'), onchange: e => m.setReceiveQuality(e.target.value) },
      ...opts(),
    );
    recv.value = String(info.recv);
    const send = h(
      'select',
      { 'aria-label': lt('Quality I send'), onchange: e => m.setSendQuality(e.target.value) },
      ...opts(),
    );
    send.value = String(info.send);
    const noise = h(
      'select',
      { 'aria-label': lt('Noise cancellation'), onchange: e => m.setNoiseCancel(e.target.value) },
      ...[
        ['normal', lt('On (recommended)')],
        ['strong', lt('Strong: noisy room, fan, traffic')],
        ['light', lt('Light: music or quiet room')],
        ['off', lt('Off')],
      ].map(([v, l]) => h('option', { value: v }, l)),
    );
    noise.value = info.noise;
    const meter = h('div', { class: 'quality-meter', role: 'status' });
    const paint = () => {
      const i = m.qualityInfo();
      meter.replaceChildren(
        h('span', {}, lt('Connection'), ' ', h('b', {}, i.tier)),
        h('span', {}, lt('Down'), ' ', h('b', {}, i.downKbps + ' kbps')),
        h('span', {}, lt('Up'), ' ', h('b', {}, i.upKbps + ' kbps')),
        h('span', {}, i.mode === 'server' ? lt('Media server') : lt('Direct')),
      );
    };
    paint();
    timer = setInterval(paint, 2000);
    pop = h(
      'div',
      { class: 'quality-pop', role: 'dialog', 'aria-label': lt('Video and sound quality') },
      h(
        'label',
        {},
        lt('Video I receive'),
        recv,
        h(
          'span',
          { class: 'hint' },
          lt(
            'Everyone can pick a different quality. Lower it to save data; the screen share is always kept sharp first.',
          ),
        ),
      ),
      h(
        'label',
        {},
        lt('Video I send'),
        send,
        h(
          'span',
          { class: 'hint' },
          lt('You upload one picture, not one per person. Choose lower if your connection is weak.'),
        ),
      ),
      h(
        'label',
        {},
        lt('Noise cancellation'),
        noise,
        h(
          'span',
          { class: 'hint' },
          info.noiseSupported
            ? lt('Removes background noise and echo from what others hear.')
            : lt('Your browser cleans noise itself; extra filtering is not available here.'),
        ),
      ),
      meter,
    );
    wrap.append(pop);
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('mousedown', outside, true);
  }
  const close = () => {
    clearInterval(timer);
    pop?.remove();
    pop = null;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside, true);
  };
  const outside = e => {
    if (!wrap.contains(e.target)) close();
  };
  btn.addEventListener('click', () => (pop ? close() : open()));
  btn.addEventListener('keydown', e => e.key === 'Escape' && close());
  wrap.append(btn);
  return wrap;
}
