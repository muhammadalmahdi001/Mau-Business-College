// Class desk, "Rubrics": build a marking rubric for practical work, score every learner against it in one grid, see
// how the class did on each criterion, and decide when learners may see their own result.
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { card } from '../../ui/misc.js';
import { button, actionButton } from '../../ui/button.js';
import { selectField, textField, checkField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { saveCsv } from '../reports.js';
import { figures, verdict, bar, rowsTable, percent, plain } from './kit.js';

const STARTER = [
  { label: lt('Not shown'), points: 0 },
  { label: lt('Partly'), points: 2 },
  { label: lt('Fully'), points: 4 },
];

export default function rubrics(c) {
  const S = `/api/v1/sessions/${c.sid}/l7/rubrics`;

  // ---- Build a rubric
  function builder(onMade) {
    const title = textField(lt('Name of the rubric'), {
      placeholder: lt('For example: Practical, database design'),
      maxlength: 120,
    });
    const crits = [];
    const list = h('div', { class: 'stack' });
    const problem = h('p', { class: 'error', role: 'alert', hidden: true });

    const levelRow = (crit, lv) => {
      const label = textField(lt('Level'), { value: lv.label, maxlength: 60 });
      const pts = textField(lt('Points'), {
        value: String(lv.points),
        type: 'number',
        min: 0,
        max: 100,
        step: 1,
      });
      const row = { label, pts };
      const el = h(
        'div',
        { class: 'row', style: { alignItems: 'flex-end' } },
        label.el,
        pts.el,
        button(lt('Remove level'), {
          small: true,
          icon: 'x',
          onclick: () => {
            if (crit.levels.length <= 2)
              return toast(lt('A criterion needs at least two levels.'), { tone: 'error' });
            crit.levels.splice(crit.levels.indexOf(row), 1);
            paint();
          },
        }),
      );
      row.el = el;
      return row;
    };
    const addCriterion = () => {
      const crit = {
        name: textField(lt('Criterion'), {
          placeholder: lt('For example: Tables and fields'),
          maxlength: 80,
        }),
        levels: [],
      };
      crit.levels = STARTER.map(l => levelRow(crit, l));
      crits.push(crit);
    };

    function paint() {
      clear(list).append(
        ...crits.map((cr, i) =>
          card(
            lt('Criterion {a}', { a: i + 1 }),
            h(
              'div',
              { class: 'stack' },
              cr.name.el,
              ...cr.levels.map(l => l.el),
              h(
                'div',
                { class: 'row' },
                button(lt('Add a level'), {
                  small: true,
                  icon: 'plus',
                  onclick: () => {
                    if (cr.levels.length >= 6) return toast(lt('At most six levels.'), { tone: 'error' });
                    cr.levels.push(levelRow(cr, { label: '', points: 0 }));
                    paint();
                  },
                }),
                button(lt('Remove criterion'), {
                  small: true,
                  icon: 'trash',
                  onclick: () => {
                    if (crits.length <= 1)
                      return toast(lt('A rubric needs at least one criterion.'), { tone: 'error' });
                    crits.splice(i, 1);
                    paint();
                  },
                }),
              ),
            ),
            { headingLevel: 'h4' },
          ),
        ),
      );
    }
    addCriterion();
    paint();

    const create = async () => {
      problem.hidden = true;
      const body = {
        title: title.value(),
        criteria: crits.map(cr => ({
          name: cr.name.value(),
          levels: cr.levels.map(l => ({ label: l.label.value(), points: Number(l.pts.value()) })),
        })),
      };
      const bad = !body.title
        ? lt('Give the rubric a name.')
        : body.criteria.some(k => !k.name)
          ? lt('Every criterion needs a name.')
          : body.criteria.some(k =>
                k.levels.some(l => !l.label || !Number.isFinite(l.points) || l.points < 0 || l.points > 100),
              )
            ? lt('Every level needs a name and points from 0 to 100.')
            : null;
      if (bad) {
        problem.textContent = bad;
        problem.hidden = false;
        return;
      }
      try {
        const r = await c.api.post(S, body);
        toast(lt('Rubric saved. It is worth {a} points.', { a: r.rubric.max }));
        onMade(r.rubric.id);
      } catch (e) {
        problem.textContent = plain(e);
        problem.hidden = false;
      }
    };

    return card(
      lt('New rubric'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'List what you will look for. For each thing, describe the levels from weakest to strongest and give each level its points.',
          ),
        ),
        title.el,
        list,
        problem,
        h(
          'div',
          { class: 'row' },
          button(lt('Add a criterion'), {
            icon: 'plus',
            onclick: () => {
              if (crits.length >= 12) return toast(lt('At most twelve criteria.'), { tone: 'error' });
              addCriterion();
              paint();
            },
          }),
          actionButton(lt('Save the rubric'), create, { kind: 'primary' }),
        ),
      ),
    );
  }

  // ---- Score everyone
  function grid(rubricId, onChange) {
    const body = h('div', { class: 'stack', 'aria-live': 'polite' });
    const load = async () => {
      clear(body).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await c.api.get(`${S}/${rubricId}/scores`);
        clear(body).append(...draw(r));
      } catch (e) {
        clear(body).append(h('p', { class: 'error', role: 'alert' }, plain(e)));
      }
    };

    const draw = r => {
      const rub = r.rubric;
      const rows = r.rows;
      const rowEls = new Map();
      const draft = new Map(rows.map(x => [x.userId, { ...x.scores }]));
      const comments = new Map(rows.map(x => [x.userId, x.comment]));
      const totalOf = uid => rub.criteria.reduce((s, cr) => s + (Number(draft.get(uid)[cr.id]) || 0), 0);

      const tableRows = rows.map(x => {
        const totalCell = h('td', { class: 'num' }, x.total == null ? '—' : `${x.total} / ${rub.max}`);
        const state = h('span', { class: 'small muted' }, x.scored ? lt('Scored') : lt('Not scored'));
        const comment = textField(lt('Comment for {a}', { a: x.name }), { value: x.comment, maxlength: 500 });
        comment.el.classList.add('sr-label-only');
        const picks = rub.criteria.map(cr => {
          const sel = selectField(
            `${x.name}: ${cr.name}`,
            [
              { value: '', label: '—' },
              ...cr.levels.map(l => ({ value: String(l.points), label: `${l.label} (${l.points})` })),
            ],
            { value: x.scores[cr.id] == null ? '' : String(x.scores[cr.id]) },
          );
          sel.el.classList.add('sr-label-only');
          sel.el.querySelector('select')?.addEventListener('change', () => {
            const v = sel.value();
            if (v === '') delete draft.get(x.userId)[cr.id];
            else draft.get(x.userId)[cr.id] = Number(v);
            totalCell.textContent = `${totalOf(x.userId)} / ${rub.max}`;
            state.textContent = lt('Changed, not saved');
          });
          return sel;
        });
        comment.el.querySelector('input')?.addEventListener('input', () => {
          comments.set(x.userId, comment.value());
          state.textContent = lt('Changed, not saved');
        });
        const saveBtn = actionButton(
          lt('Save'),
          async () => {
            const sc = draft.get(x.userId);
            if (!Object.keys(sc).length)
              return toast(lt('Choose at least one level first.'), { tone: 'error' });
            const res = await c.api.put(`${S}/${rubricId}/scores/${x.userId}`, {
              scores: sc,
              comment: comments.get(x.userId) || '',
            });
            totalCell.textContent = `${res.total} / ${res.max}`;
            state.textContent =
              Object.keys(sc).length === rub.criteria.length ? lt('Scored') : lt('Partly scored');
            toast(lt('Saved for {a}.', { a: x.name }));
            onChange?.();
          },
          { small: true },
        );
        const tr = h(
          'tr',
          {},
          h('th', { scope: 'row' }, x.name),
          ...picks.map(p => h('td', {}, p.el)),
          totalCell,
          h('td', {}, comment.el),
          h('td', {}, h('div', { class: 'row' }, saveBtn, state)),
        );
        rowEls.set(x.userId, tr);
        return tr;
      });

      const summary = r.summary;
      const out = [
        figures([
          { label: lt('Students'), value: summary.students },
          {
            label: lt('Fully scored'),
            value: summary.scored,
            tone: summary.scored === summary.students ? 'ok' : undefined,
          },
          {
            label: lt('Class average'),
            value: summary.averagePct == null ? '—' : percent(summary.averagePct),
          },
          { label: lt('Worth'), value: lt('{a} points', { a: rub.max }) },
        ]),
        h(
          'div',
          {
            class: 'table-wrap',
            tabindex: '0',
            role: 'region',
            'aria-label': lt('Scoring grid, scrolls sideways'),
          },
          h(
            'table',
            { class: 'table' },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { scope: 'col' }, lt('Student')),
                ...rub.criteria.map(cr =>
                  h('th', { scope: 'col' }, `${cr.name} (${Math.max(...cr.levels.map(l => l.points))})`),
                ),
                h('th', { scope: 'col', class: 'num' }, lt('Total')),
                h('th', { scope: 'col' }, lt('Comment')),
                h('th', { scope: 'col' }, ''),
              ),
            ),
            h('tbody', {}, tableRows),
          ),
        ),
        r.byCriterion.some(k => k.scored)
          ? card(
              lt('How the class did on each criterion'),
              h(
                'div',
                { class: 'stack' },
                r.byCriterion.map(k =>
                  bar(k.name, k.average ?? 0, {
                    max: k.top,
                    text: k.average == null ? '—' : `${k.average} / ${k.top}`,
                    tone: k.average != null && k.average / k.top < 0.5 ? 'warn' : 'ok',
                  }),
                ),
              ),
              { headingLevel: 'h4' },
            )
          : null,
        h(
          'div',
          { class: 'row' },
          button(lt('Download the marks (spreadsheet)'), {
            icon: 'download',
            onclick: () =>
              saveCsv(
                `rubric-${rub.title.replace(/\W+/g, '-')}.csv`,
                r.rows.map(x => ({
                  name: x.name,
                  ...Object.fromEntries(rub.criteria.map(cr => [cr.name, draft.get(x.userId)[cr.id] ?? ''])),
                  total: totalOf(x.userId),
                  max: rub.max,
                  comment: comments.get(x.userId) || '',
                })),
                [
                  { key: 'name', label: lt('Student') },
                  ...rub.criteria.map(cr => ({ key: cr.name, label: cr.name })),
                  { key: 'total', label: lt('Total') },
                  { key: 'max', label: lt('Out of') },
                  { key: 'comment', label: lt('Comment') },
                ],
              ),
          }),
        ),
      ];
      return out;
    };
    load();
    return { el: body, reload: load };
  }

  // ---- The screen
  const screen = () => {
    const wrap = h('div', { class: 'stack' });
    let selected = null;
    const release = h('div', { class: 'stack' });
    const gridBox = h('div', { class: 'stack' });
    const top = h('div', { class: 'stack' });

    const show = async id => {
      selected = id;
      clear(gridBox);
      clear(release);
      if (!id) return;
      const g = grid(id, () => {});
      gridBox.append(g.el);
      try {
        const all = await c.api.get(S);
        const rub = all.rubrics.find(x => x.id === id);
        if (!rub) return;
        const rel = checkField(lt('Learners can see their own result'), {
          checked: rub.released,
          hint: lt('Keep this off while you are still marking. Turn it on when the marks are final.'),
        });
        rel.input.addEventListener('change', async () => {
          try {
            await c.api.post(`${S}/${id}/release`, { released: rel.value() });
            toast(
              rel.value() ? lt('Learners can now see their results.') : lt('Results hidden from learners.'),
            );
          } catch (e) {
            rel.set(!rel.value());
            toast(plain(e), { tone: 'error' });
          }
        });
        release.append(
          card(
            rub.title,
            h(
              'div',
              { class: 'stack' },
              rel.el,
              actionButton(
                lt('Delete this rubric'),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('Delete “{a}”?', { a: rub.title }),
                    text: lt('The rubric and every score in it are removed.'),
                    confirmLabel: lt('Delete'),
                    danger: true,
                  });
                  if (!ok) return;
                  await c.api.del(`${S}/${id}`);
                  toast(lt('Rubric deleted.'));
                  await refresh(null);
                },
                { kind: 'danger', small: true },
              ),
            ),
            { headingLevel: 'h3' },
          ),
        );
      } catch (e) {
        release.append(h('p', { class: 'error', role: 'alert' }, plain(e)));
      }
    };

    async function refresh(pick) {
      clear(top);
      try {
        const r = await c.api.get(S);
        if (!r.rubrics.length) {
          top.append(
            verdict(
              'info',
              lt('No rubric for this class yet.'),
              lt('Build one below, then score each learner against it.'),
            ),
          );
          await show(null);
          return;
        }
        const id = pick || (r.rubrics.some(x => x.id === selected) ? selected : r.rubrics[0].id);
        const sel = selectField(
          lt('Rubric'),
          r.rubrics.map(x => ({
            value: x.id,
            label: `${x.title} (${lt('{a} points', { a: x.max })}${x.released ? ', ' + lt('shared with learners') : ''})`,
          })),
          { value: id, onchange: v => show(v) },
        );
        top.append(sel.el);
        await show(id);
      } catch (e) {
        top.append(h('p', { class: 'error', role: 'alert' }, plain(e)));
      }
    }
    refresh();
    wrap.append(
      top,
      release,
      gridBox,
      builder(id => refresh(id)),
    );
    return { el: wrap, stop() {} };
  };

  return screen();
}
