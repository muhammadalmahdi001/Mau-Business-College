// Replay library for learners: continue where you stopped, filter by new / in progress / watched, search by class
// name, grouped by week. Positions are kept on this device by the study player. Opening one goes to the study player.
import { h, mount, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { chip } from '../../ui/chip.js';
import { segmented, textField, selectField } from '../../ui/field.js';
import { lt } from '../../learn/i18n.js';
import { ZONE, safeStorage, metric } from '../../learn/common.js';
import { fmtStamp, fmtDayLabel } from '../../learn/lib/time.js';
import {
  annotate,
  continueWatching,
  applyFilter,
  sortItems,
  groupByWeek,
  counts,
  totalWatchLeftMin,
} from '../../learn/lib/replay-progress.js';

export const SEEN_KEY = 'lc_replay_seen_v1';
const STATE_WORD = { new: 'New', progress: 'In progress', watched: 'Watched' };
const STATE_TONE = { new: 'info', progress: 'waiting', watched: 'covered' };

async function loadItems() {
  const dash = await api.get('/api/v1/dashboard/student');
  const ended = dash.past.filter(s => s.status === 'ended').slice(-40);
  const lists = await Promise.allSettled(ended.map(s => api.get(`/api/v1/sessions/${s.id}/recordings`)));
  const items = [];
  lists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    r.value.recordings
      .filter(x => x.state === 'complete')
      .forEach((rec, n, all) =>
        items.push({
          sessionId: ended[i].id,
          recId: rec.id,
          title: all.length > 1 ? `${ended[i].title} (${n + 1})` : ended[i].title,
          at: ended[i].plannedStart,
          durationSec: rec.durationMs ? Math.round(rec.durationMs / 1000) : null,
        }),
      );
  });
  return items;
}

function readSeen(store) {
  try {
    return JSON.parse(store?.getItem(SEEN_KEY) || '{}');
  } catch {
    return {};
  }
}

function replayRow(i) {
  return h(
    'li',
    { class: 'rp-row' },
    h(
      'a',
      { class: 'rp-main', href: `#/watch/${i.sessionId}/${i.recId}` },
      h('span', { class: 'icon-bubble' }, icon('play')),
      h(
        'span',
        { class: 'grow' },
        h('span', { class: 'title' }, i.title),
        h(
          'span',
          { class: 'sub' },
          `${fmtDayLabel(i.at, ZONE)}${i.durationSec ? ' · ' + fmtStamp(i.durationSec) : ''}${i.state === 'progress' ? ' · ' + lt('Stopped at {t}', { t: fmtStamp(i.positionSec) }) : ''}`,
        ),
        i.state === 'progress'
          ? h(
              'span',
              { class: 'rp-bar', 'aria-hidden': 'true' },
              h('span', { style: { width: i.pct + '%' } }),
            )
          : null,
      ),
      chip(lt(STATE_WORD[i.state]), STATE_TONE[i.state]),
    ),
    h(
      'a',
      { class: 'btn btn-tertiary btn-small', href: `#/study/${i.sessionId}` },
      icon('book', { size: 16 }),
      h('span', {}, lt('Study sheet')),
    ),
  );
}

export default async function replayLibrary({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Replays'),
      lede: lt('Watch a class again at your own speed. Your place in each one is remembered on this device.'),
    }),
    body,
  );
  const store = safeStorage();
  let all;
  try {
    all = annotate(await loadItems(), store);
  } catch (e) {
    return mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
  if (!all.length)
    return mount(
      body,
      empty({
        icon: 'play',
        title: lt('No recordings yet'),
        text: lt('When a trainer records a class, the replay shows up here after the class ends.'),
      }),
    );

  const c = counts(all);
  let state = 'all';
  let order = 'newest';
  const q = textField(lt('Search replays'), { type: 'search', placeholder: lt('A class name') });
  const list = h('div', { class: 'stack' });
  const strip = h('div', {});
  const paint = () => {
    const shown = sortItems(applyFilter(all, { state, q: q.input.value }), order);
    mount(
      list,
      shown.length
        ? groupByWeek(shown, ZONE).map(g =>
            h(
              'section',
              {},
              h(
                'h3',
                { class: 'rp-week' },
                lt(g.label.startsWith('Week of') ? 'Week of {d}' : g.label, { d: g.label.slice(8) }),
              ),
              h('ul', { class: 'rp-list' }, g.items.map(replayRow)),
            ),
          )
        : empty({
            icon: 'search',
            title: lt('No replays match'),
            text: lt('Try another word or choose All.'),
          }),
    );
  };
  const cont = continueWatching(all, readSeen(store));
  mount(
    strip,
    cont.length
      ? card(
          lt('Continue watching'),
          h(
            'div',
            { class: 'rp-continue' },
            cont.map(i =>
              h(
                'a',
                { class: 'rp-card', href: `#/watch/${i.sessionId}/${i.recId}` },
                h('span', { class: 'title' }, i.title),
                h(
                  'span',
                  { class: 'small muted' },
                  lt('Stopped at {t} of {d}', {
                    t: fmtStamp(i.positionSec),
                    d: fmtStamp(i.durationSec || 0),
                  }),
                ),
                h(
                  'span',
                  { class: 'rp-bar', 'aria-hidden': 'true' },
                  h('span', { style: { width: i.pct + '%' } }),
                ),
                h('span', { class: 'btn btn-primary btn-small' }, icon('play', { size: 16 }), lt('Resume')),
              ),
            ),
          ),
        )
      : null,
  );
  const left = totalWatchLeftMin(all);
  mount(
    body,
    h(
      'div',
      { class: 'metrics' },
      metric(lt('Replays'), c.all, { iconName: 'play' }),
      metric(lt('New'), c.new, { iconName: 'star', tone: c.new ? 'waiting' : '' }),
      metric(lt('Watched'), c.watched, { iconName: 'check-circle' }),
      metric(
        lt('Left to watch'),
        left >= 60
          ? lt('{h} h {m} min', { h: Math.floor(left / 60), m: left % 60 })
          : lt('{m} min', { m: left }),
        { iconName: 'clock' },
      ),
    ),
    strip,
    h(
      'div',
      { class: 'toolbar' },
      q.el,
      segmented(
        [
          { value: 'all', label: lt('All') },
          { value: 'new', label: lt('New') },
          { value: 'progress', label: lt('In progress') },
          { value: 'watched', label: lt('Watched') },
        ],
        {
          value: 'all',
          label: lt('Show'),
          onchange: v => {
            state = v;
            paint();
          },
        },
      ).el,
      selectField(
        lt('Order'),
        [
          { value: 'newest', label: lt('Newest first') },
          { value: 'oldest', label: lt('Oldest first') },
        ],
        {
          value: 'newest',
          onchange: v => {
            order = v;
            paint();
          },
        },
      ).el,
    ),
    list,
  );
  q.input.addEventListener('input', debounce(paint, 150));
  paint();
}
