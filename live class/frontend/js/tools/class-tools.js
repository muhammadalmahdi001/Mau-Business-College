// Tools inside the live class. Trainers get five screens: Pick a student, Groups, Class pulse, Questions, Summary.
// Learners get the summary and homework screen. Each screen is built for its job; none is generated from a list.
import { h, clear } from '../core/dom.js';
import { card, stat } from '../ui/misc.js';
import { actionButton, button } from '../ui/button.js';
import { segmented, selectField } from '../ui/field.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { num, names, grid, pill, run, facts, pct } from './kit.js';
import classControls from './class-controls.js';
import classLive from './class-live.js';
import classDesk from './desk/index.js';

export default function classTools(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const body = h('div', { class: 'stack' });
  const screens = c.isStaff
    ? [
        { value: 'pick', label: lt('Pick a student'), build: pickScreen },
        { value: 'groups', label: lt('Groups'), build: groupsScreen },
        { value: 'pulse', label: lt('Class pulse'), build: pulseScreen },
        { value: 'questions', label: lt('Questions'), build: questionsScreen },
        { value: 'summary', label: lt('Summary'), build: summaryScreen },
        ...classLive(c),
        ...classControls(c),
        ...classDesk(c),
      ]
    : [{ value: 'summary', label: lt('Summary and homework'), build: summaryScreen }];
  let stop = null;
  const show = v => {
    stop?.();
    stop = null;
    clear(body);
    const s = screens.find(x => x.value === v) || screens[0];
    const out = s.build();
    body.append(out.el || out);
    stop = out.stop || null;
  };
  const nav =
    screens.length > 1
      ? segmented(screens, { value: screens[0].value, onchange: show, label: lt('Teaching tools') })
      : null;

  // ---- Pick a student: fair random, nobody is picked twice until everyone has had a turn
  function pickScreen() {
    const count = num(lt('How many students'), { value: 1, min: 1, max: 5 });
    const result = h('div', { class: 'picked', 'aria-live': 'polite' });
    const history = h('div', { class: 'stack' });
    const loadHistory = () =>
      run(
        history,
        () => c.api.get(`${S}/cold-call`),
        r => {
          const rows = (r.draws || []).slice(-5).reverse();
          history.append(
            h('h3', {}, lt('Recent picks')),
            grid(
              rows,
              [
                {
                  label: lt('When'),
                  get: d => new Date(d.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                },
                {
                  label: lt('Picked'),
                  get: d =>
                    names(d.picked).join(', ') || (Array.isArray(d.picked) ? d.picked.join(', ') : ''),
                },
              ],
              { emptyText: lt('No one has been picked yet.') },
            ),
          );
        },
      );
    const pick = async () => {
      const r = await c.api.post(`${S}/cold-call`, { count: count.value() || 1 });
      clear(result).append(
        ...(r.picked || []).map(p =>
          h(
            'div',
            { class: 'pick-card' },
            h('div', { class: 'pick-name' }, p.name),
            p.chancePct != null
              ? h('div', { class: 'muted' }, lt('Chance this round: {a}', { a: pct(p.chancePct) }))
              : null,
          ),
        ),
      );
      loadHistory();
    };
    loadHistory();
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Pick a student'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Fair and random. Students who have not had a turn are more likely to be picked.'),
          ),
          h(
            'div',
            { class: 'row' },
            count.el,
            actionButton(lt('Pick now'), pick, { kind: 'primary', icon: 'users' }),
          ),
          result,
        ),
      ),
      history,
    );
  }

  // ---- Groups: preview, then create rooms
  function groupsScreen() {
    const n = num(lt('Number of groups'), { value: 4, min: 2, max: 10 });
    const mode = selectField(
      lt('How to mix'),
      [
        { value: 'balanced', label: lt('Balanced: spread strong and quiet students') },
        { value: 'random', label: lt('Random') },
      ],
      { value: 'balanced' },
    );
    const out = h('div', { class: 'stack' });
    const draw = (r, apply) => {
      clear(out).append(
        apply ? pill(lt('Rooms created'), 'covered') : null,
        h(
          'div',
          { class: 'cards-grid' },
          (r.groups || r.pairs || []).map(g =>
            card(
              g.name,
              h(
                'ul',
                { class: 'rows' },
                names(g.members).map(m => h('li', {}, m)),
              ),
              { headingLevel: 'h3' },
            ),
          ),
        ),
        r.pairs?.some(p => p.repeat)
          ? h('p', { class: 'muted' }, lt('Some pairs have worked together before.'))
          : null,
      );
    };
    const groups = apply => async () => {
      const r = await c.api.post(`${S}/groups/propose`, {
        groups: n.value() || 4,
        mode: mode.value(),
        apply,
      });
      draw(r, apply);
    };
    const pairs = apply => async () => {
      const r = await c.api.post(`${S}/pairs`, { apply });
      draw(r, apply);
    };
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Make groups'),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'form-grid' }, n.el, mode.el),
          h(
            'div',
            { class: 'row' },
            actionButton(lt('Preview groups'), groups(false), { icon: 'users' }),
            actionButton(lt('Create group rooms'), groups(true), { kind: 'primary' }),
            actionButton(lt('Pair everyone up'), pairs(false)),
            actionButton(lt('Create pair rooms'), pairs(true)),
          ),
        ),
      ),
      out,
    );
  }

  // ---- Class pulse: what to do next, from the live signals
  function pulseScreen() {
    const box = h('div', { class: 'stack' });
    const load = () =>
      run(
        box,
        () =>
          Promise.all([
            c.api.get(`${S}/pace`).catch(() => null),
            c.api.get(`${S}/participation-equity`).catch(() => null),
            c.api.get(`${S}/talk-time`).catch(() => null),
            c.api.get(`${S}/engagement`).catch(() => null),
            c.api.get(`${S}/b4/present-at-risk`).catch(() => null),
            c.api.get(`${S}/b4/understanding`).catch(() => null),
          ]),
        ([pace, equity, talk, eng, risk, und]) => {
          box.append(
            pace
              ? card(
                  lt('Pace'),
                  h(
                    'div',
                    { class: 'stack' },
                    h('p', { class: 'lead' }, pace.advice || lt('Pace looks fine.')),
                    h(
                      'div',
                      { class: 'stats' },
                      stat(lt('Go faster'), pace.faster ?? 0),
                      stat(lt('Slow down'), pace.slower ?? 0),
                      stat(lt('Confused'), pace.confused ?? 0),
                      stat(lt('Want a break'), pace.breakVotes ?? 0),
                    ),
                  ),
                )
              : null,
            talk
              ? card(
                  lt('Who is talking'),
                  h(
                    'div',
                    { class: 'stack' },
                    h(
                      'div',
                      {
                        class: 'meter',
                        role: 'img',
                        'aria-label': lt('Trainer talks {a} percent of the time', {
                          a: Math.round(talk.staffPct ?? 0),
                        }),
                      },
                      h('span', { style: { width: `${Math.round(talk.staffPct ?? 0)}%` } }),
                    ),
                    h(
                      'p',
                      { class: 'muted' },
                      lt('Trainer {a}% · students {b}%. {c} students have spoken.', {
                        a: Math.round(talk.staffPct ?? 0),
                        b: 100 - Math.round(talk.staffPct ?? 0),
                        c: talk.studentsWhoSpoke ?? 0,
                      }),
                    ),
                  ),
                )
              : null,
            equity
              ? card(
                  lt('Participation'),
                  h(
                    'div',
                    { class: 'stack' },
                    h('p', { class: 'lead' }, equity.verdict || ''),
                    facts(
                      {
                        presentStudents: equity.presentStudents,
                        participated: equity.participated,
                        silent: equity.silent,
                      },
                      {
                        labels: {
                          presentStudents: lt('Present'),
                          participated: lt('Took part'),
                          silent: lt('Have not taken part'),
                        },
                      },
                    ),
                  ),
                )
              : null,
            risk?.students?.length
              ? card(
                  lt('Present today, but may need support'),
                  grid(risk.students, [
                    { label: lt('Student'), get: s => s.name },
                    { label: lt('Usually attends'), get: s => pct(s.ratePct) },
                    { label: lt('Missed of last 3'), get: s => s.recentMissed },
                    { label: lt('Why'), get: s => s.reason },
                  ]),
                )
              : null,
            und?.polls?.length
              ? card(
                  lt('Understanding checks'),
                  grid(und.polls, [
                    { label: lt('Poll'), get: p => p.title },
                    { label: lt('Answers'), get: p => p.responses },
                    { label: lt('Correct'), get: p => pct(p.correctPct) },
                  ]),
                )
              : null,
            eng?.scores?.length
              ? card(
                  lt('Most and least involved'),
                  grid(
                    [...eng.scores].sort((a, b) => b.score - a.score),
                    [
                      { label: lt('Student'), get: s => s.name },
                      { label: lt('Score'), get: s => s.score },
                      { label: lt('Answers'), get: s => s.answers },
                      { label: lt('Chat'), get: s => s.chat },
                      { label: lt('Questions'), get: s => s.questions },
                    ],
                  ),
                )
              : null,
          );
        },
      );
    load();
    const t = setInterval(load, 30000);
    return {
      el: h(
        'div',
        { class: 'stack' },
        h('div', { class: 'row' }, button(lt('Refresh'), { icon: 'refresh', onclick: load })),
        box,
      ),
      stop: () => clearInterval(t),
    };
  }

  // ---- Questions: who is waiting longest
  function questionsScreen() {
    const box = h('div', { class: 'stack' });
    const load = () =>
      run(
        box,
        () => c.api.get(`${S}/b4/question-triage`),
        r =>
          box.append(
            card(
              lt('Questions to answer next'),
              grid(
                r.questions || [],
                [
                  { label: '#', get: q => q.rank },
                  { label: lt('Question'), get: q => q.text },
                  { label: lt('Asked by'), get: q => q.name },
                  { label: lt('Votes'), get: q => q.votes },
                  { label: lt('Waiting'), get: q => lt('{a} min', { a: q.waitMin }) },
                  { label: '', get: q => (q.overdue ? pill(lt('Waiting long'), 'problem') : '') },
                ],
                { emptyText: lt('No open questions.') },
              ),
            ),
          ),
      );
    load();
    const t = setInterval(load, 20000);
    return {
      el: h(
        'div',
        { class: 'stack' },
        h('div', { class: 'row' }, button(lt('Refresh'), { icon: 'refresh', onclick: load })),
        box,
      ),
      stop: () => clearInterval(t),
    };
  }

  // ---- Summary and homework (trainers and learners)
  function summaryScreen() {
    const sum = h('div'),
      hw = h('div');
    run(
      sum,
      () => c.api.get(`${S}/b3/summary?sentences=5`),
      r =>
        sum.append(
          card(
            lt('What this class covered'),
            h(
              'p',
              { class: 'readable' },
              r.summary || lt('The summary appears once there is enough chat and captions.'),
            ),
          ),
        ),
    );
    run(
      hw,
      () => c.api.get(`${S}/action-items`),
      r =>
        hw.append(
          card(
            lt('Homework and deadlines mentioned'),
            grid(
              r.items || [],
              [
                { label: lt('What was said'), get: i => i.text },
                { label: lt('Due'), get: i => i.due },
              ],
              { emptyText: lt('No homework or deadlines were mentioned yet.') },
            ),
          ),
        ),
    );
    return h('div', { class: 'stack' }, sum, hw);
  }
  show(screens[0].value);
  return { el: h('div', { class: 'stack' }, nav?.el, body), stop: () => stop?.() };
}
