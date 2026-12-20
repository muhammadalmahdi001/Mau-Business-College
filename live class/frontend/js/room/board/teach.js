// Teaching tools that use the live class: timer, fair random picker, group maker, learner turns, spotlight, follow-the-trainer view.
import * as V from './lib/vec.js';
import { fmtClock, timerLeft, clock } from './lib/extras.js';
import { h } from '../../core/dom.js';
import { panel, field, numInput, select, textBtn, note } from './ui.js';

export function openTimer(ctl) {
  const TIMER = `/api/v1/sessions/${ctl.c.sid}/l4/timer`;
  const P = panel(ctl, { id: 'timer', title: 'Timer' });
  const live = () => ctl.store.objects().filter(o => o.k === 'timer');
  const list = h('div', { class: 'bd-timers', 'aria-live': 'off' });
  const mins = numInput(5, { min: 0, max: 600, step: 1 }),
    secs = numInput(0, { min: 0, max: 59, step: 1 });
  const label = h('input', {
    class: 'bd-in',
    placeholder: 'e.g. Group task',
    'aria-label': 'What the time is for',
  });
  const call = (action, extra = {}) =>
    ctl.c.api
      .post(TIMER, { page: ctl.store.st.page, action, ...extra })
      .catch(e => ctl.toast(e.plain, 'error'));
  const draw = () => {
    list.replaceChildren(
      ...live().map(t => {
        const left = timerLeft(t);
        return h(
          'div',
          { class: 'bd-trow' },
          h('strong', {}, t.label || 'Timer'),
          h('span', { class: 'mono' }, fmtClock(left)),
          textBtn(t.paused ? 'Resume' : 'Pause', () => call(t.paused ? 'resume' : 'pause', { id: t.id })),
          textBtn('+1 min', () => call('add', { id: t.id, seconds: 60 })),
          textBtn('Reset', () => call('reset', { id: t.id })),
          textBtn('Remove', () => call('remove', { id: t.id })),
        );
      }),
    );
  };
  const quick = h(
    'div',
    { class: 'bd-chips' },
    [1, 2, 5, 10, 15, 30].map(m =>
      textBtn(`${m} min`, () =>
        call('start', {
          seconds: m * 60,
          label: label.value.slice(0, 60),
          x: ctl.viewCentre()[0],
          y: ctl.viewCentre()[1] - 120,
        }),
      ),
    ),
  );
  P.body.append(
    quick,
    h('div', { class: 'bd-row2' }, field('Minutes', mins), field('Seconds', secs)),
    field('Label', label),
    h(
      'div',
      { class: 'bd-row2' },
      textBtn(
        'Start countdown',
        () => {
          const s = Number(mins.value) * 60 + Number(secs.value);
          if (s < 1) return ctl.toast('Set at least one second.', 'info');
          call('start', {
            seconds: s,
            label: label.value.slice(0, 60),
            x: ctl.viewCentre()[0],
            y: ctl.viewCentre()[1] - 120,
          });
        },
        { kind: 'primary' },
      ),
      textBtn('Start stopwatch', () =>
        call('start', {
          mode: 'up',
          label: label.value.slice(0, 60),
          x: ctl.viewCentre()[0],
          y: ctl.viewCentre()[1] - 120,
        }),
      ),
    ),
    list,
    note(
      'Everyone sees the same time, even if their own clock is wrong. A bell sounds when it reaches zero.',
    ),
  );
  const t = setInterval(draw, 500);
  const sub = ctl.store.subscribe(draw);
  const close = P.close;
  P.el.addEventListener('DOMNodeRemoved', () => {});
  const obs = new MutationObserver(() => {
    if (!ctl.wrap.contains(P.el)) {
      clearInterval(t);
      sub();
      obs.disconnect();
    }
  });
  obs.observe(ctl.wrap, { childList: true });
  void close;
  draw();
}

export function openPicker(ctl) {
  const ROSTER = `/api/v1/sessions/${ctl.c.sid}/l4/roster`;
  const P = panel(ctl, { id: 'picker', title: 'Who answers? / Groups' });
  const out = h('div', { class: 'bd-pick-out', role: 'status', 'aria-live': 'polite' });
  const n = numInput(1, { min: 1, max: 10, step: 1 });
  const write = h('input', { type: 'checkbox' });
  const run = async (path, body) => {
    try {
      return await ctl.c.api.post(`${ROSTER}/${path}`, {
        page: ctl.store.st.page,
        write: write.checked,
        x: ctl.viewCentre()[0],
        y: ctl.viewCentre()[1],
        ...body,
      });
    } catch (e) {
      out.textContent = e.plain || e.message;
      return null;
    }
  };
  const pick = textBtn(
    'Pick someone',
    async () => {
      const r = await run('pick', { n: Number(n.value) || 1 });
      if (!r) return;
      out.replaceChildren(
        h('div', { class: 'bd-pickname' }, r.picks.map(p => p.name).join(', ')),
        h(
          'div',
          { class: 'bd-hint' },
          r.round === 'complete'
            ? 'Everyone has had a turn. The next pick starts a new round.'
            : `${r.remaining} not yet picked this round.`,
        ),
      );
    },
    { kind: 'primary' },
  );
  const reset = textBtn('Start a new round', async () => {
    const r = await run('pick', { n: 1, reset: true, write: false });
    if (r) out.textContent = 'A new round has started.';
  });
  const gn = numInput(4, { min: 2, max: 20, step: 1 });
  const mode = select(
    [
      ['size', 'people in each group'],
      ['count', 'number of groups'],
    ],
    'size',
    () => {},
  );
  const groups = textBtn(
    'Make groups',
    async () => {
      const v = Number(gn.value) || 4;
      const r = await run('groups', mode.value === 'size' ? { size: v } : { count: v });
      if (!r) return;
      out.replaceChildren(
        ...r.groups.map(g =>
          h(
            'div',
            { class: 'bd-group' },
            h('strong', {}, g.name),
            h('div', {}, g.members.map(m => m.name).join(', ')),
          ),
        ),
        h(
          'div',
          { class: 'bd-hint' },
          r.repeatedPairs
            ? `${r.repeatedPairs} pair(s) worked together before.`
            : 'Nobody is paired with someone from the last grouping.',
        ),
      );
    },
    { kind: 'primary' },
  );
  P.body.append(
    h('div', { class: 'bd-sub' }, 'Pick learners fairly'),
    h('div', { class: 'bd-row2' }, field('How many', n), pick, reset),
    h('div', { class: 'bd-sub' }, 'Make groups'),
    h('div', { class: 'bd-row2' }, field('Number', gn), field('Count', mode), groups),
    h('label', { class: 'bd-check' }, write, h('span', {}, 'Also write the result on the board')),
    out,
    note(
      'Only the learners who are in the room right now are included. Nobody is picked twice until everyone has had a turn.',
    ),
  );
}

export function openTurns(ctl) {
  const TURNS = `/api/v1/sessions/${ctl.c.sid}/l4`;
  const P = panel(ctl, { id: 'turns', title: 'Learners at the board' });
  const list = h('div', { class: 'bd-queue', 'aria-live': 'polite' });
  const secs = select(
    [
      ['60', '1 minute'],
      ['180', '3 minutes'],
      ['300', '5 minutes'],
      ['600', '10 minutes'],
      ['1200', '20 minutes'],
    ],
    '180',
    () => {},
  );
  const stickyApprove = h('input', { type: 'checkbox', checked: true });
  stickyApprove.addEventListener('change', () =>
    ctl.c.api
      .put(`${TURNS}/sticky/settings`, { approve: stickyApprove.checked })
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  const openAll = h('input', { type: 'checkbox', checked: ctl.store.st.open });
  openAll.addEventListener('change', () =>
    ctl.c.api
      .put(`/api/v1/sessions/${ctl.c.sid}/wb/permissions`, { open: openAll.checked })
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  async function load() {
    try {
      const r = await ctl.c.api.get(`${TURNS}/turn`);
      list.replaceChildren(
        ...(r.queue.length
          ? r.queue.map(q =>
              h(
                'div',
                { class: 'bd-trow' },
                h('strong', {}, q.name),
                textBtn(
                  'Give a turn',
                  async () => {
                    await ctl.c.api
                      .post(`${TURNS}/turn/grant`, { userId: q.userId, seconds: Number(secs.value) })
                      .catch(e => ctl.toast(e.plain, 'error'));
                    load();
                  },
                  { kind: 'primary' },
                ),
              ),
            )
          : [h('p', { class: 'bd-hint' }, 'Nobody is waiting for a turn.')]),
        ...Object.entries(r.grants || {}).map(([uid, until]) =>
          h(
            'div',
            { class: 'bd-trow' },
            h(
              'span',
              {},
              `${ctl.nameOf?.(uid) || 'A learner'} is drawing until ${new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            ),
            textBtn('Take it back', async () => {
              await ctl.c.api
                .post(`${TURNS}/turn/revoke`, { userId: uid })
                .catch(e => ctl.toast(e.plain, 'error'));
              load();
            }),
          ),
        ),
      );
    } catch (e) {
      list.textContent = e.plain || e.message;
    }
  }
  ctl.on('turn-queue', load);
  P.body.append(
    field('Length of a turn', secs),
    list,
    h('label', { class: 'bd-check' }, openAll, h('span', {}, 'Let every learner draw (the whole class)')),
    h(
      'label',
      { class: 'bd-check' },
      stickyApprove,
      h('span', {}, 'I approve learner sticky notes before others see them'),
    ),
    note(
      'A learner asks with the “Ask for a turn” button. When their time is up, drawing rights end by themselves.',
    ),
  );
  load();
}

// Spotlight: dims everything except a rectangle the trainer drags; learners see it too.
export function startSpotlight(ctl) {
  const LIVE = `/api/v1/sessions/${ctl.c.sid}/l4/live`;
  if (ctl.spot) {
    ctl.spot = null;
    ctl.c.api.post(LIVE, { type: 'spot', page: ctl.store.st.page, off: true }).catch(() => {});
    ctl.requestDraw();
    return ctl.toast('Spotlight off.', 'info');
  }
  const prev = ctl.tool;
  let a = null;
  ctl.hint?.('Drag a box around what everyone should look at.');
  ctl.tools.spotlight = {
    cursor: 'crosshair',
    down(e, p) {
      a = p;
    },
    move(e, p) {
      if (!a) return;
      ctl.marquee = {
        x: Math.min(a[0], p[0]),
        y: Math.min(a[1], p[1]),
        w: Math.abs(p[0] - a[0]),
        h: Math.abs(p[1] - a[1]),
        x0: a[0],
        y0: a[1],
      };
      ctl.requestDraw();
    },
    up(e, p) {
      ctl.marquee = null;
      if (a && Math.abs(p[0] - a[0]) > 20 && Math.abs(p[1] - a[1]) > 20) {
        const r = {
          x: Math.min(a[0], p[0]),
          y: Math.min(a[1], p[1]),
          w: Math.abs(p[0] - a[0]),
          h: Math.abs(p[1] - a[1]),
        };
        ctl.spot = { ...r, page: ctl.store.st.page };
        ctl.c.api
          .post(LIVE, { type: 'spot', page: ctl.store.st.page, ...r })
          .catch(err => ctl.toast(err.plain, 'error'));
      }
      a = null;
      ctl.hint?.('');
      ctl.setTool(prev === 'spotlight' ? 'select' : prev);
      ctl.requestDraw();
    },
  };
  ctl.setTool('spotlight');
}

// Follow the trainer: the trainer's pan and zoom are sent (at most ten times a second); learners who follow see the same part of the board.
export function setupFollow(ctl) {
  const FOLLOW = `/api/v1/sessions/${ctl.c.sid}/l4/live`;
  let last = 0,
    timer = null;
  ctl.following = !ctl.c.isStaff;
  const send = () => {
    timer = null;
    last = performance.now();
    const v = ctl.view;
    ctl.c.api
      .post(FOLLOW, {
        type: 'view',
        page: ctl.store.st.page,
        x: Math.round(v.x),
        y: Math.round(v.y),
        z: Math.round(v.z * 1000) / 1000,
      })
      .catch(() => {});
  };
  if (ctl.c.isStaff)
    ctl.on('view', () => {
      if (timer) return;
      timer = setTimeout(send, Math.max(0, 120 - (performance.now() - last)));
    });
  ctl.applyTrainerView = d => {
    if (ctl.c.isStaff || !ctl.following || d.page !== ctl.store.st.page) return;
    // the trainer's window may be a different shape: keep their centre in view at their zoom, limited to our screen
    const { w, h: hh } = ctl.size();
    ctl.view.z = V.clamp(d.z, 0.1, 8);
    ctl.view.x = d.x;
    ctl.view.y = d.y;
    void w;
    void hh;
    ctl.requestDraw();
    ctl.emit('view');
  };
  ctl.loadTrainerView = async () => {
    try {
      const r = await ctl.c.api.get(`${FOLLOW}/state`);
      if (r.view) ctl.applyTrainerView(r.view);
      ctl.spot = r.spot && r.spot.page === ctl.store.st.page ? r.spot : null;
      ctl.requestDraw();
    } catch {
      /* not critical */
    }
  };
}
