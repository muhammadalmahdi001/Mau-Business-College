// Class desk, "Class activities": call on someone fairly so nobody is skipped or picked twice, split the class into groups,
// show a finished poll as a chart on the board, and decide when students may read the lesson dictation. Anything can be
// shown on the board straight away by choosing a board page, or kept here to read out.
import { h, clear, copyText } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, selectField, checkField, segmented } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { downloadButton } from '../kit.js';
import { group, panel, stack, figures, verdict, bar, rowsTable, clock, plain } from './kit.js';

export default function activities(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const L4 = `${S}/l4`;

  // Board page chooser shared by the three tools that can write to the board.
  const boardChoice = () => {
    const put = checkField(lt('Also put it on the board'), { checked: false });
    const holder = h('div');
    let pages = [{ id: 'p1' }];
    const pick = selectField(
      lt('Board page'),
      pages.map((p, i) => ({ value: p.id, label: lt('Page {a}', { a: i + 1 }) })),
      { value: 'p1' },
    );
    c.api
      .get(`${S}/wb`)
      .then(r => {
        pages = r.pages;
        const sel = pick.el.querySelector('select');
        if (sel) {
          clear(sel).append(
            ...pages.map((p, i) =>
              h('option', { value: p.id, selected: p.id === r.current }, lt('Page {a}', { a: i + 1 })),
            ),
          );
        }
      })
      .catch(() => {});
    const sync = () => (pick.el.hidden = !put.value());
    put.input.addEventListener('change', sync);
    sync();
    return {
      el: h('div', { class: 'stack' }, put.el, pick.el, holder),
      write: () => put.value(),
      page: () => pick.value(),
    };
  };

  // ---- Call on someone
  const calls = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const n = selectField(
      lt('How many students'),
      [1, 2, 3, 4, 5].map(v => ({ value: v, label: String(v) })),
      { value: 1 },
    );
    const board = boardChoice();
    const history = [];
    const ask = async reset => {
      try {
        const body = { n: Number(n.value()), reset: !!reset };
        if (board.write()) Object.assign(body, { write: true, page: board.page() });
        const r = await c.api.post(`${L4}/roster/pick`, body);
        history.unshift({ at: Date.now(), names: r.picks.map(p => p.name) });
        clear(out).append(
          h(
            'div',
            { class: 'desk-figure' },
            h('div', { class: 'desk-figure-label' }, lt('Next up')),
            h(
              'div',
              { class: 'desk-figure-value', style: { fontSize: '2rem' } },
              r.picks.map(p => p.name).join(' · '),
            ),
          ),
          figures([
            { label: lt('Not yet called'), value: r.remaining },
            { label: lt('Round'), value: r.round === 'running' ? lt('Running') : lt('Just started') },
          ]),
          r.remaining === 0
            ? verdict('info', lt('Everyone has been called. The next pick starts a new round.'))
            : null,
          history.length > 1
            ? h(
                'p',
                { class: 'muted small' },
                lt('Called before: {a}', {
                  a: history
                    .slice(1, 6)
                    .map(x => x.names.join(', '))
                    .join(' · '),
                }),
              )
            : null,
        );
      } catch (e) {
        clear(out).append(
          h(
            'p',
            { class: 'error', role: 'alert' },
            e.message === 'nobody_to_pick' ? lt('There is nobody in the room to pick.') : plain(e),
          ),
        );
      }
    };
    return {
      el: card(
        lt('Call on someone'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Picks at random, but never the same student twice until everyone has had a turn.'),
          ),
          n.el,
          board.el,
          h(
            'div',
            { class: 'row' },
            actionButton(lt('Pick'), () => ask(false), { kind: 'primary' }),
            actionButton(lt('Start a new round'), () => ask(true)),
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Groups
  const groups = () => {
    const how = segmented(
      [
        { value: 'count', label: lt('A number of groups') },
        { value: 'size', label: lt('A size for each group') },
      ],
      { value: 'count', label: lt('Make groups by') },
    );
    const count = textField(lt('How many groups'), { type: 'number', value: '3', min: 1, max: 20 });
    const size = textField(lt('Students in each group'), { type: 'number', value: '4', min: 2, max: 20 });
    const names = textField(lt('Group names (optional)'), {
      placeholder: lt('Red, Blue, Green'),
      hint: lt('Separate with commas. Up to 12.'),
    });
    const board = boardChoice();
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const sync = () => {
      count.el.hidden = how.value() !== 'count';
      size.el.hidden = how.value() !== 'size';
    };
    how.el.addEventListener('click', () => setTimeout(sync));
    sync();
    const make = async () => {
      clear(out);
      const body =
        how.value() === 'count' ? { count: Number(count.value()) } : { size: Number(size.value()) };
      const nm = names
        .value()
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
      if (nm.length) body.names = nm.slice(0, 12);
      if (board.write()) Object.assign(body, { write: true, page: board.page() });
      try {
        const r = await c.api.post(`${L4}/roster/groups`, body);
        const text = r.groups.map(g => `${g.name}: ${g.members.map(m => m.name).join(', ')}`).join('\n');
        out.append(
          h(
            'div',
            { class: 'desk-two' },
            r.groups.map(g =>
              card(
                g.name,
                h(
                  'ul',
                  { class: 'rows' },
                  g.members.map(m => h('li', {}, m.name)),
                ),
                { headingLevel: 'h4' },
              ),
            ),
          ),
          h(
            'div',
            { class: 'row' },
            actionButton(lt('Copy as text'), async () => (await copyText(text), toast(lt('Copied.')))),
            actionButton(lt('Make them again'), make),
          ),
        );
      } catch (e) {
        out.append(
          h(
            'p',
            { class: 'error', role: 'alert' },
            e.message === 'nobody_to_group' ? lt('There is nobody in the room to group.') : plain(e),
          ),
        );
      }
    };
    return {
      el: card(
        lt('Make groups'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Splits everyone in the room into groups at random, as even as possible.'),
          ),
          how.el,
          count.el,
          size.el,
          names.el,
          board.el,
          actionButton(lt('Make the groups'), make, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Poll as a chart on the board
  const pollChart = () => {
    const box = h('div', { class: 'stack' });
    c.api
      .get(`${S}/polls`)
      .then(r => {
        const done = r.polls.filter(p => p.status === 'closed' || p.status === 'open');
        if (!done.length)
          return void box.append(
            verdict(
              'info',
              lt('There is no poll to show yet.'),
              lt('Run a poll first, then show its result here.'),
            ),
          );
        const poll = selectField(
          lt('Poll'),
          done.map(p => ({
            value: p.id,
            label: `${p.title} (${p.status === 'open' ? lt('open') : lt('closed')})`,
          })),
          { value: done[0].id },
        );
        const type = segmented(
          [
            { value: 'bar', label: lt('Bars') },
            { value: 'pie', label: lt('Pie') },
            { value: 'line', label: lt('Line') },
          ],
          { value: 'bar', label: lt('Kind of chart') },
        );
        const board = boardChoice();
        const out = h('div', { class: 'stack', 'aria-live': 'polite' });
        box.append(
          card(
            lt('Show a poll as a chart'),
            h(
              'div',
              { class: 'stack' },
              poll.el,
              type.el,
              h(
                'p',
                { class: 'muted small' },
                lt('The chart is drawn on the board page you choose, with the answers counted now.'),
              ),
              h('div', { class: 'stack' }, h('label', {}, lt('Board page')), board.el),
              actionButton(
                lt('Draw it on the board'),
                async () => {
                  clear(out);
                  try {
                    const res = await c.api.post(`${L4}/poll-chart`, {
                      pollId: poll.value(),
                      page: board.page(),
                      type: type.value(),
                    });
                    out.append(
                      verdict(
                        'ok',
                        lt('Drawn on the board.'),
                        lt('{a} answer(s) counted.', { a: res.total }),
                      ),
                      ...res.counts.map((n, i) =>
                        bar(lt('Option {a}', { a: i + 1 }), n, {
                          max: Math.max(res.total, 1),
                          text: String(n),
                        }),
                      ),
                    );
                  } catch (e) {
                    out.append(h('p', { class: 'error', role: 'alert' }, plain(e)));
                  }
                },
                { kind: 'primary' },
              ),
              out,
            ),
          ),
        );
      })
      .catch(e => box.append(h('p', { class: 'error', role: 'alert' }, plain(e))));
    return { el: box, stop() {} };
  };

  // ---- Dictation
  const dictation = () =>
    panel(c, {
      title: lt('Lesson dictation'),
      why: lt('Words you dictated during the lesson. Students can read them only after you release them.'),
      path: `${L4}/dictation`,
      every: 30,
      actions: [
        downloadButton(lt('Download as text'), 'GET', `${L4}/dictation.txt`, `dictation-${c.sid}.txt`),
      ],
      draw(r, box, reload) {
        const rel = checkField(lt('Students can read the dictation'), {
          checked: r.released,
          hint: lt('Keep this off until the lesson is over.'),
        });
        rel.input.addEventListener('change', async () => {
          try {
            await c.api.put(`${L4}/dictation/release`, { released: rel.value() });
            toast(rel.value() ? lt('Students can now read it.') : lt('Hidden from students.'));
            reload();
          } catch (e) {
            toast(plain(e), { tone: 'error' });
            rel.set(!rel.value());
          }
        });
        box.append(
          rel.el,
          r.lines.length
            ? rowsTable(r.lines, [
                { label: lt('Time'), get: x => clock(x.ts ?? x.at) },
                { label: lt('Words'), get: x => x.text },
                { label: lt('Language'), get: x => (x.lang === 'sw' ? 'Kiswahili' : 'English') },
              ])
            : h('p', { class: 'muted' }, lt('Nothing has been dictated yet.')),
        );
      },
    });

  return group(
    [
      { id: 'call', label: lt('Call on someone'), build: calls },
      { id: 'groups', label: lt('Groups'), build: groups },
      { id: 'chart', label: lt('Poll chart'), build: pollChart },
      { id: 'dictation', label: lt('Dictation'), build: () => stack(dictation()) },
    ],
    { label: lt('Class activities'), prefix: 'act' },
  );
}
