import { t } from '../core/i18n.js';
// Control bar under the stage: microphone, camera, screen, hand, reactions, layout, and the lifecycle controls for trainers.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { prefs } from '../core/state.js';
import { button, iconButton, actionButton } from '../ui/button.js';
import { menuButton } from '../ui/menu.js';
import { toast } from '../ui/toast.js';
import { qualityMenu } from './quality-menu.js';

import { lt } from '../learn/i18n.js';
// Only reactions the server approves are accepted; the list is fetched when the room opens.
let EMOJI = [
  ['👍', lt('Thumbs up')],
  ['👏', lt('Applause')],
  ['❓', lt('Question')],
  ['✅', lt('Yes')],
  ['❌', lt('No')],
  ['🙂', lt('Smile')],
];

export function buildControls(c, { onLeave, onLifecycle }) {
  const S = `/api/v1/sessions/${c.sid}`;
  const el = h('div', { class: 'controls', role: 'toolbar', 'aria-label': lt('Class controls') });
  let ui = {
    micOn: true,
    camOn: true,
    sharing: false,
    audioOnly: false,
    perms: { mic: true, cam: true, screen: false },
    layout: prefs.get().roomLayout,
  };
  let handUp = false;

  const toggle = (name, label, onIcon, offIcon, get, perm, flip) => {
    const b = h('button', { type: 'button', class: 'btn btn-secondary btn-toggle', 'aria-pressed': 'true' });
    b.addEventListener('click', () => {
      if (perm() === false) {
        toast(
          name === 'mic' ? lt('The trainer has locked microphones.') : lt('The trainer has locked cameras.'),
          {
            tone: 'error',
          },
        );
        return;
      }
      flip();
    });
    b.paint = () => {
      const on = get(),
        locked = perm() === false;
      b.classList.toggle('is-off', !on || locked);
      b.setAttribute('aria-pressed', String(on && !locked));
      b.replaceChildren(
        icon(on && !locked ? onIcon : offIcon),
        h(
          'span',
          {},
          locked ? lt('{a} locked', { a: label }) : on ? t(`room.${name}.on`) : t(`room.${name}.off`),
        ),
      );
      b.title = on
        ? lt('Turn {a} off ({b})', { a: label.toLowerCase(), b: name === 'mic' ? 'M' : 'V' })
        : lt('Turn {a} on ({b})', { a: label.toLowerCase(), b: name === 'mic' ? 'M' : 'V' });
    };
    return b;
  };
  const mic = toggle(
    'mic',
    'Microphone',
    'mic',
    'mic-off',
    () => ui.micOn,
    () => ui.perms.mic,
    () => c.shared.media?.setMic(!ui.micOn),
  );
  const cam = toggle(
    'cam',
    'Camera',
    'video',
    'video-off',
    () => ui.camOn && !ui.audioOnly,
    () => ui.perms.cam,
    () => c.shared.media?.setCam(!ui.camOn),
  );
  const share = h('button', {
    type: 'button',
    class: 'btn btn-secondary',
    onclick: async () => {
      if (!ui.perms.screen && !c.isStaff) {
        toast(lt('Screen sharing is switched off for you. Ask the trainer.'), { tone: 'error' });
        return;
      }
      try {
        await c.shared.media?.toggleShare();
      } catch (e) {
        toast(e.plain || e.message, { tone: 'error' });
      }
    },
  });
  const hand = h('button', {
    type: 'button',
    class: 'btn btn-secondary btn-toggle',
    dataset: { role: 'hand' },
    onclick: () => toggleHand(),
  });
  async function toggleHand() {
    try {
      if (handUp) await api.post(`${S}/hand/lower`);
      else await api.post(`${S}/hand/raise`);
      handUp = !handUp;
      paint();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  c.on('shortcut.hand', toggleHand);
  c.on('hand.queue', d => {
    const up = (d?.queue || []).some(x => x.userId === c.me.id);
    if (up !== handUp) {
      handUp = up;
      paint();
    }
  });
  const react = menuButton({
    label: lt('Send a reaction'),
    kind: 'text',
    iconName: 'smile',
    align: 'left',
    items: () =>
      EMOJI.map(([e, name]) => ({
        label: `${e}  ${name}`,
        run: () => api.post(`${S}/reactions`, { emoji: e }).catch(x => toast(x.plain, { tone: 'error' })),
      })),
  });
  c.api
    .get('/api/v1/reactions/approved')
    .then(r => {
      const names = Object.fromEntries(EMOJI);
      EMOJI = r.emoji.map(e => [e, names[e] || 'Reaction']);
    })
    .catch(() => {});
  const audioOnly = c.cls.policy.audioOnlyAllowed
    ? h('button', {
        type: 'button',
        class: 'btn btn-secondary btn-toggle',
        onclick: () => c.shared.media?.toggleAudioOnly(),
      })
    : null;
  const layoutMenu = menuButton({
    label: lt('Layout'),
    kind: 'text',
    iconName: 'layout',
    align: 'left',
    items: [
      ['gallery', lt('Gallery')],
      ['speaker', lt('Speaker')],
      ['tiles', lt('Tiles')],
    ].map(([v, l]) => ({
      label: l,
      run: () => {
        c.shared.media?.setLayout(v);
        prefs.set({ roomLayout: v });
        api.put(`${S}/layout/me`, { layout: v }).catch(() => {});
      },
    })),
  });

  const staff = h('div', { class: 'row' });
  function paintStaff() {
    const st = c.session.status;
    mount(
      staff,
      ['scheduled', 'open', 'draft'].includes(st)
        ? actionButton(t('room.start'), () => onLifecycle('start'), { kind: 'primary', icon: 'play' })
        : null,
      st === 'live' ? actionButton(t('room.pause'), () => onLifecycle('pause'), { icon: 'pause' }) : null,
      st === 'paused'
        ? actionButton(t('room.resume'), () => onLifecycle('resume'), { kind: 'primary', icon: 'play' })
        : null,
      ['live', 'paused'].includes(st)
        ? actionButton(
            'Mute everyone',
            async () => {
              await api.post(`${S}/media/mute-all`);
              toast(lt('Everyone is muted.'), { tone: 'success' });
            },
            { icon: 'mic-off' },
          )
        : null,
      ['live', 'paused'].includes(st)
        ? actionButton(t('room.end'), () => onLifecycle('end'), { kind: 'danger-outline', icon: 'stop' })
        : null,
    );
  }

  function paint() {
    mic.paint();
    cam.paint();
    share.replaceChildren(icon('screen'), h('span', {}, ui.sharing ? t('room.share.stop') : t('room.share')));
    share.classList.toggle('btn-danger-outline', ui.sharing);
    hand.classList.toggle('is-off', false);
    hand.setAttribute('aria-pressed', String(handUp));
    hand.replaceChildren(icon('hand'), h('span', {}, handUp ? t('room.hand.lower') : t('room.hand.raise')));
    if (audioOnly) {
      audioOnly.setAttribute('aria-pressed', String(ui.audioOnly));
      audioOnly.replaceChildren(
        icon('wifi'),
        h('span', {}, ui.audioOnly ? lt('Audio only on') : lt('Audio only')),
      );
    }
    paintStaff();
  }

  mount(
    el,
    mic,
    cam,
    share,
    h('span', { class: 'sep' }),
    hand,
    react,
    audioOnly,
    qualityMenu(c),
    layoutMenu,
    c.isStaff ? h('span', { class: 'sep' }) : null,
    c.isStaff ? staff : null,
    h('span', { class: 'spacer' }),
    button(t('room.leave'), { kind: 'danger-outline', icon: 'logout', onclick: onLeave }),
  );
  c.on('media.ui', s => {
    ui = s;
    paint();
  });
  c.on('media.policy', () => paint());
  paint();
  return { el, refresh: paint };
}
