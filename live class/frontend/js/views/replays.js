// Replays: every class with a recording, then a player with chapters, transcript and bookmarks.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDateTime, fmtDuration } from '../core/format.js';
import { pageHead, card, bubble } from '../ui/misc.js';
import { statusChip } from '../ui/chip.js';
import { button } from '../ui/button.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { replayPlayer } from '../room/replay-player.js';
import { banner } from '../ui/banner.js';

import { lt } from '../learn/i18n.js';
export default async function replays(ctx) {
  const { root, me, scope, query } = ctx;
  // Learners get the batch L2 replay library, unless a deep link asks to play one recording straight away.
  if (me.role === 'student' && !query?.play) return (await import('./learn/replay-library.js')).default(ctx);
  const staff = me.role === 'trainer' || me.role === 'admin';
  const list = h('div', {}, loading());
  const player = h('div');
  let active = null;
  root.append(
    pageHead({
      title: staff ? lt('Recordings') : lt('Replays'),
      lede: lt(
        'Watch a class again at your own speed. Captions and a searchable transcript are shown when they exist.',
      ),
    }),
    player,
    list,
  );

  async function play(sid, rec, cls) {
    active?.stop();
    active = null;
    mount(player, loading(lt('Opening the recording')));
    try {
      const p = await replayPlayer({
        sid,
        rec,
        staff: staff && ['lead', 'co', 'admin'].includes(cls?.relation || 'lead'),
      });
      active = p;
      mount(
        player,
        card(cls?.title || lt('Recording'), p.el, {
          actions: button(lt('Close player'), {
            kind: 'tertiary',
            onclick: () => {
              p.stop();
              active = null;
              mount(player);
            },
          }),
        }),
      );
      player.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      mount(
        player,
        banner(
          'problem',
          lt('This recording cannot be opened'),
          e.plain === 'Request failed. Try again.'
            ? lt('It may not be ready yet, or the replay period has ended.')
            : e.plain,
        ),
      );
    }
  }
  scope.add(() => active?.stop());

  async function load() {
    const dash = await api.get(`/api/v1/dashboard/${staff ? 'trainer' : 'student'}`);
    const past = (dash.past || []).slice(0, 30);
    const rows = await Promise.all(
      past.map(async s => ({
        s,
        recs: (await api.get(`/api/v1/sessions/${s.id}/recordings`).catch(() => ({ recordings: [] })))
          .recordings,
      })),
    );
    const withRecs = rows.filter(r => r.recs.length);
    mount(
      list,
      withRecs.length
        ? h(
            'div',
            { class: 'stack' },
            withRecs.map(({ s, recs }) =>
              card(
                s.title,
                h(
                  'ul',
                  { class: 'rows' },
                  recs.map(r =>
                    h(
                      'li',
                      {},
                      bubble('play'),
                      h(
                        'div',
                        { class: 'grow' },
                        h('div', { class: 'title' }, fmtDateTime(r.startedAt)),
                        h(
                          'div',
                          { class: 'sub' },
                          r.durationMs ? fmtDuration(r.durationMs) : lt('Length unknown'),
                          r.missing?.length ? lt(' · {a} segments missing', { a: r.missing.length }) : '',
                        ),
                      ),
                      statusChip(r.state),
                      r.state === 'complete' && r.playable !== false
                        ? button(lt('Watch replay'), {
                            kind: 'primary',
                            small: true,
                            icon: 'play',
                            onclick: () => play(s.id, r, s),
                          })
                        : h('span', { class: 'small muted' }, lt('Not ready')),
                    ),
                  ),
                ),
                { className: 'card-flat' },
              ),
            ),
          )
        : empty({
            icon: 'play',
            title: lt('No recordings yet'),
            text: lt('When a trainer records a class, the replay shows up here after the class ends.'),
          }),
    );
    if (query.sid && query.rid) {
      const hit = rows.find(r => r.s.id === query.sid);
      const rec = hit?.recs.find(r => r.id === query.rid);
      if (rec) play(query.sid, rec, hit.s);
    }
  }
  try {
    await load();
  } catch (e) {
    mount(list, errorBox(e, load));
  }
}
