// Phone layout for the live room. Most learners join from a phone, where the side panel pushes the video off
// the screen. Below 820px a dock at the bottom gives one-tap access to chat, hand, captions and the other tabs;
// the tabs open as a sheet over the video instead of beside it. Focus mode hides everything except the stage.
// On a wide screen nothing is added: the CSS keeps the dock and sheet hidden.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { lt } from '../learn/i18n.js';
import { learnPrefs, setLearnerPrefs } from '../learn/prefs-sync.js';

export default function mobileDock(c) {
  if (c.isStaff) return null;
  let dock = null;
  let unread = 0;
  let sheetOpen = false;
  const page = () => document.querySelector('.room-page');
  const side = () => document.querySelector('.room-side');

  const badge = h('span', { class: 'dock-badge', hidden: true, 'aria-hidden': 'true' });
  const setSheet = open => {
    sheetOpen = open;
    page()?.classList.toggle('sheet-open', open);
    side()?.setAttribute('aria-hidden', String(!open && window.matchMedia('(max-width: 820px)').matches));
    dock?.querySelector('[data-dock="tools"]')?.setAttribute('aria-expanded', String(open));
    if (open) side()?.querySelector('[role=tab][aria-selected=true]')?.focus?.();
  };
  const openTab = id => {
    c.showTab?.(id);
    if (id === 'chat') {
      unread = 0;
      badge.hidden = true;
    }
    setSheet(true);
  };
  const dockButton = (key, iconName, label, onclick, extra = null) =>
    h(
      'button',
      { type: 'button', class: 'dock-btn', dataset: { dock: key }, onclick, 'aria-label': label },
      icon(iconName, { size: 22 }),
      h('span', {}, label),
      extra,
    );

  const applyFocus = () => {
    const on = learnPrefs.get().focusMode;
    page()?.classList.toggle('focus-mode', on);
    dock?.querySelector('[data-dock="focus"]')?.setAttribute('aria-pressed', String(on));
    if (on) setSheet(false);
  };

  c.on('chat.message', d => {
    if (sheetOpen || d.userId === c.me?.id) return;
    unread += 1;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    badge.hidden = false;
  });

  return {
    id: 'dock',
    start() {
      dock = h(
        'nav',
        { class: 'room-dock', 'aria-label': lt('Quick actions') },
        dockButton('chat', 'chat', lt('Chat'), () => openTab('chat'), badge),
        dockButton('hand', 'hand', lt('Hand'), () => document.querySelector('[data-role="hand"]')?.click()),
        dockButton('cc', 'caption', lt('Captions'), () =>
          setLearnerPrefs({ captions: !learnPrefs.get().captions }),
        ),
        dockButton('focus', 'maximize', lt('Focus'), () =>
          setLearnerPrefs({ focusMode: !learnPrefs.get().focusMode }),
        ),
        dockButton('tools', 'menu', lt('More'), () => setSheet(!sheetOpen)),
      );
      document.body.append(dock);
      const close = h(
        'button',
        { type: 'button', class: 'sheet-close btn btn-secondary btn-small', onclick: () => setSheet(false) },
        icon('x', { size: 16 }),
        h('span', {}, lt('Close')),
      );
      side()?.prepend(close);
      const backdrop = h('div', { class: 'sheet-backdrop', onclick: () => setSheet(false) });
      page()?.append(backdrop);
      this._cleanup = [() => dock.remove(), () => close.remove(), () => backdrop.remove()];
      this._unsub = learnPrefs.subscribe(() => {
        applyFocus();
        dock
          .querySelector('[data-dock="cc"]')
          ?.setAttribute('aria-pressed', String(learnPrefs.get().captions));
      });
      this._key = e => {
        if (e.key === 'Escape' && sheetOpen) setSheet(false);
      };
      document.addEventListener('keydown', this._key);
      applyFocus();
      dock.querySelector('[data-dock="cc"]')?.setAttribute('aria-pressed', String(learnPrefs.get().captions));
      setSheet(false);
    },
    stop() {
      this._unsub?.();
      document.removeEventListener('keydown', this._key);
      (this._cleanup || []).forEach(fn => fn());
      page()?.classList.remove('sheet-open', 'focus-mode');
    },
  };
}
