// Offline centre: what is waiting on this device to be sent, what the app stores locally, and how much space it uses.
// Nothing here is hidden from the learner, and every item can be sent, discarded or cleared.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { app } from '../../core/state.js';
import { pageHead, card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { empty } from '../../ui/empty.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { outbox, flushOutbox, safeStorage, metric } from '../../learn/common.js';
import {
  summarize,
  ageText,
  formatBytes,
  usageText,
  localDataReport,
  clearLocal,
} from '../../learn/lib/storage-report.js';

const RISK_TONE = { high: 'problem', medium: 'waiting', low: 'neutral' };

async function cacheInfo() {
  if (typeof caches === 'undefined') return { supported: false, names: [], files: 0 };
  try {
    const names = await caches.keys();
    let files = 0;
    for (const n of names) files += (await (await caches.open(n)).keys()).length;
    return { supported: true, names, files };
  } catch {
    return { supported: false, names: [], files: 0 };
  }
}

async function workerState() {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  if (!reg) return 'none';
  return reg.active ? 'active' : reg.installing || reg.waiting ? 'installing' : 'none';
}

function queueCard(rerun) {
  const sum = summarize(outbox.list());
  if (!sum.count)
    return card(
      lt('Waiting to be sent'),
      empty({
        icon: 'check-circle',
        title: lt('Nothing is waiting'),
        text: lt('Everything you did has reached the server.'),
      }),
    );
  return card(
    lt('Waiting to be sent'),
    h(
      'div',
      { class: 'stack' },
      sum.hasQuiz && !app.get().online
        ? banner(
            'problem',
            lt('A quiz answer is waiting'),
            lt(
              'Reconnect soon and keep this app open. A quiz that is not sent before the time limit may not count.',
            ),
          )
        : null,
      sum.staleCount
        ? banner(
            'waiting',
            lt('{n} items are over a day old', { n: sum.staleCount }),
            lt('Old items may be refused by the server. You can discard the ones you no longer need.'),
          )
        : null,
      h(
        'ul',
        { class: 'rows' },
        sum.items.map(i =>
          h(
            'li',
            {},
            h(
              'span',
              { class: 'icon-bubble' },
              icon(i.kind.startsWith('quiz') ? 'quiz' : i.kind === 'note' ? 'pencil' : 'send'),
            ),
            h(
              'div',
              { class: 'grow' },
              h(
                'div',
                { class: 'title' },
                lt(i.title.startsWith('Note: ') ? 'Class note' : i.title),
                i.title.startsWith('Note: ') ? ` · ${i.title.slice(6)}` : '',
              ),
              h(
                'div',
                { class: 'sub' },
                `${lt(i.note)} · ${lt('saved {when}', { when: ageText(i.ageMs) })} · ${formatBytes(i.bytes)}`,
              ),
            ),
            chip(
              i.risk === 'high' ? lt('Important') : i.risk === 'medium' ? lt('Normal') : lt('Minor'),
              RISK_TONE[i.risk],
            ),
            button(lt('Discard'), {
              kind: 'tertiary',
              small: true,
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Discard this item?'),
                    text: lt('It will not be sent. This cannot be undone.'),
                    confirmLabel: lt('Discard'),
                    danger: true,
                  }))
                )
                  return;
                outbox.discard(i.key);
                rerun();
              },
            }),
          ),
        ),
      ),
      h(
        'div',
        { class: 'row wrap' },
        actionButton(
          lt('Send everything now'),
          async () => {
            const r = await flushOutbox();
            toast(
              r.offline
                ? lt('Still offline. Your changes are safe on this device.')
                : lt('Sent {n} items.', { n: r.sent.length }),
              { tone: r.offline ? 'info' : 'success' },
            );
            if (r.dropped.length)
              toast(lt('{n} items were refused by the server and removed.', { n: r.dropped.length }), {
                tone: 'error',
                ms: 9000,
              });
            rerun();
          },
          { kind: 'primary', icon: 'send' },
        ),
      ),
    ),
  );
}

function localCard(store, rerun) {
  const rows = localDataReport(store);
  return card(
    lt('Stored on this device'),
    rows.length
      ? h(
          'ul',
          { class: 'rows' },
          rows.map(r =>
            h(
              'li',
              {},
              h('span', { class: 'icon-bubble' }, icon('database')),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, lt(r.title)),
                h(
                  'div',
                  { class: 'sub' },
                  `${lt(r.note)} · ${formatBytes(r.bytes)}${r.count ? ' · ' + lt('{n} items', { n: r.count }) : ''}`,
                ),
              ),
              button(lt('Clear'), {
                kind: 'tertiary',
                small: true,
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: lt('Clear {name}?', { name: lt(r.title).toLowerCase() }),
                      text: lt('This only affects this device.'),
                      confirmLabel: lt('Clear'),
                      danger: true,
                    }))
                  )
                    return;
                  clearLocal(store, r.key);
                  rerun();
                },
              }),
            ),
          ),
        )
      : h('p', { class: 'muted' }, lt('Nothing is stored yet.')),
  );
}

export default async function offlineCentre({ root, scope }) {
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('Offline centre'),
      lede: lt('What this device is holding for you, so nothing is lost when the network drops.'),
    }),
    body,
  );
  const store = safeStorage();

  async function draw() {
    const [est, cache, worker] = await Promise.all([
      navigator.storage?.estimate?.().catch(() => null),
      cacheInfo(),
      workerState(),
    ]);
    const use = usageText(est);
    const online = app.get().online;
    mount(
      body,
      online
        ? null
        : banner(
            'waiting',
            lt('You are offline'),
            lt(
              'You can keep reading pages you already opened. Anything you write is kept here and sent when you are back.',
            ),
          ),
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Connection'), online ? lt('Online') : lt('Offline'), {
          iconName: 'wifi',
          tone: online ? 'covered' : 'waiting',
        }),
        metric(lt('Waiting to send'), outbox.size(), {
          iconName: 'send',
          tone: outbox.size() ? 'waiting' : '',
        }),
        metric(lt('Saved pages'), cache.supported ? cache.files : '—', {
          iconName: 'file',
          hint: cache.supported ? lt('{n} caches', { n: cache.names.length }) : lt('Not supported'),
        }),
        metric(
          lt('Offline app'),
          worker === 'active'
            ? lt('Ready')
            : worker === 'installing'
              ? lt('Installing')
              : lt('Not installed'),
          { iconName: 'download', hint: worker === 'active' ? lt('The app opens without a network') : '' },
        ),
      ),
      queueCard(draw),
      store
        ? localCard(store, draw)
        : banner(
            'waiting',
            lt('Storage is switched off'),
            lt('Notes and quiz answers cannot be kept on this device while the network is down.'),
          ),
      card(
        lt('Space used'),
        h(
          'div',
          { class: 'stack-sm' },
          h('p', {}, use.text),
          use.pct !== null
            ? h('progress', { class: 'cx-meter', max: 100, value: use.pct, 'aria-label': lt('Storage used') })
            : null,
          cache.supported && cache.files
            ? actionButton(
                lt('Clear saved pages'),
                async () => {
                  if (
                    !(await confirmDialog({
                      title: lt('Clear saved pages?'),
                      text: lt(
                        'Pages will download again the next time you open them. Your notes and quiz answers are not affected.',
                      ),
                      confirmLabel: lt('Clear'),
                      danger: true,
                    }))
                  )
                    return;
                  for (const n of await caches.keys()) await caches.delete(n);
                  toast(lt('Saved pages cleared.'), { tone: 'success' });
                  draw();
                },
                { kind: 'secondary', small: true, icon: 'trash' },
              )
            : null,
        ),
      ),
      h('p', { class: 'hint' }, lt('Nothing on this page is sent anywhere until you choose to send it.')),
    );
  }

  const unsub = outbox.onChange(() => draw());
  const onNet = () => draw();
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  scope.add(() => {
    unsub();
    window.removeEventListener('online', onNet);
    window.removeEventListener('offline', onNet);
  });
  await draw();
  void api;
}
