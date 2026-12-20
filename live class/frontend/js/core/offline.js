// Connection awareness: a banner when the device is offline, and a small queue for writes that should survive a drop
// (private notes, hand raise). Reads always go straight to the network.
import { h } from './dom.js';
import { icon } from './icons.js';
import { app } from './state.js';

let banner = null;
const queue = [];

function paint(online) {
  if (online) {
    banner?.remove();
    banner = null;
    return;
  }
  if (banner) return;
  banner = h(
    'div',
    {
      class: 'banner banner-waiting',
      role: 'status',
      style: {
        position: 'fixed',
        left: '16px',
        bottom: '16px',
        zIndex: 850,
        maxWidth: '420px',
        boxShadow: 'var(--shadow-2)',
      },
    },
    icon('wifi'),
    h(
      'div',
      { class: 'banner-body' },
      h('div', { class: 'banner-title' }, 'You are offline'),
      h('div', {}, 'We will keep trying. Anything you wrote is kept until you are back.'),
    ),
  );
  document.body.append(banner);
}

export function initOffline() {
  paint(navigator.onLine);
  app.subscribe(s => paint(s.online));
  window.addEventListener('online', flush);
}

// Run `fn` now; if the network is down, keep it and run it when the connection returns.
export async function whenOnline(fn) {
  if (navigator.onLine) {
    try {
      return await fn();
    } catch (e) {
      if (e.status) throw e;
    }
  }
  queue.push(fn);
}

async function flush() {
  while (queue.length) {
    const fn = queue.shift();
    try {
      await fn();
    } catch (e) {
      if (!e.status) {
        queue.unshift(fn);
        break;
      }
    }
  }
}
