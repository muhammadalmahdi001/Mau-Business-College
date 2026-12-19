// Learning support: extra time for students with an approved adjustment, the grade bands a cohort is measured against,
// and a planner that tells a student what average they still need to pass. Admins change extra time and bands;
// trainers can read the bands and use the planner for their own cohorts.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDate } from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { selectField, textField } from '../ui/field.js';
import { chip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { group, figures, verdict, bar, rowsTable, percent } from '../tools/desk/kit.js';

const REASONS = {
  approved_adjustment: lt('Approved adjustment'),
  language: lt('Language support'),
  assistive_technology: lt('Uses assistive technology'),
  other: lt('Other reason'),
};
const BAND = {
  distinction: lt('Distinction'),
  credit: lt('Credit'),
  pass: lt('Pass'),
  fail: lt('Below pass'),
  'no result': lt('No result yet'),
};
const BAND_TONE = {
  distinction: 'covered',
  credit: 'info',
  pass: 'neutral',
  fail: 'problem',
  'no result': 'waiting',
};
const problemText = e =>
  ({
    thresholds_must_descend: lt('Distinction must be above credit, and credit above pass.'),
    factor_below_1_1: lt('Extra time must be at least 10% more, or choose “no extra time” to remove it.'),
    student_not_found: lt('That student could not be found.'),
    weights_exceed_100: lt('The two weights together cannot be more than 100%.'),
    cohortId_required: lt('Choose a cohort first.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function learningSupport({ root, me }) {
  const admin = me.role === 'admin';
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('Learning support'),
      lede: lt(
        'Extra time, grade bands and pass planning. These decide how students are measured, so changes are recorded.',
      ),
    }),
    body,
  );
  let cohorts = [];
  try {
    cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  } catch (e) {
    return void body.append(banner('problem', lt('Could not load cohorts.'), problemText(e)));
  }
  if (!cohorts.length) return void body.append(banner('info', lt('There are no cohorts yet.')));

  // One cohort chooser shared by the three screens.
  let cohortId = cohorts[0].cohortId;
  const listeners = [];
  const chooser = selectField(
    lt('Cohort'),
    cohorts.map(c => ({
      value: c.cohortId,
      label: `${c.course} · ${c.unit} (${lt('{a} students', { a: c.size })})`,
    })),
    { value: cohortId, onchange: v => ((cohortId = v), listeners.forEach(f => f())) },
  );
  const cache = new Map();
  const bandsOf = async (id, fresh = false) => {
    if (!fresh && cache.has(id)) return cache.get(id);
    const r = await api.get(`/api/v1/b7/learn/bands?cohortId=${encodeURIComponent(id)}`);
    cache.set(id, r);
    return r;
  };

  // ---- Extra time
  const extra = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const pick = h('div', { class: 'stack' });
    let sel = null;
    const factor = selectField(
      lt('How much extra time'),
      [
        { value: '1.1', label: lt('10% more') },
        { value: '1.25', label: lt('25% more') },
        { value: '1.5', label: lt('50% more') },
        { value: '2', label: lt('Double') },
        { value: '1', label: lt('No extra time (remove)') },
      ],
      { value: '1.25' },
    );
    const reason = selectField(
      lt('Why'),
      Object.entries(REASONS).map(([value, label]) => ({ value, label })),
      { value: 'approved_adjustment' },
    );
    const days = textField(lt('For how many days'), {
      type: 'number',
      value: '180',
      min: 1,
      max: 730,
      hint: lt('It ends by itself after this time.'),
    });
    const loadList = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get('/api/v1/b7/learn/extra-time');
        clear(box).append(
          rowsTable(
            r.rows,
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Extra time'), get: x => `×${x.factor}`, align: 'end' },
              { label: lt('Why'), get: x => REASONS[x.reason] || x.reason },
              { label: lt('Until'), get: x => fmtDate(x.until) },
            ],
            { emptyText: lt('Nobody has extra time at the moment.') },
          ),
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, problemText(e)));
      }
    };
    const loadStudents = async () => {
      clear(pick).append(h('p', { class: 'muted' }, lt('Loading students…')));
      try {
        const r = await bandsOf(cohortId);
        sel = selectField(
          lt('Student'),
          r.rows.map(x => ({ value: x.userId, label: x.name })),
          { value: r.rows[0]?.userId },
        );
        clear(pick).append(sel.el);
      } catch (e) {
        clear(pick).append(h('p', { class: 'error', role: 'alert' }, problemText(e)));
      }
    };
    listeners.push(loadStudents);
    loadList();
    loadStudents();
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(lt('Who has extra time'), box),
        card(
          lt('Give or remove extra time'),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt(
                'Quizzes and tests give this student more time automatically. The reason is kept in the record.',
              ),
            ),
            chooser.el,
            pick,
            factor.el,
            reason.el,
            days.el,
            actionButton(
              lt('Save'),
              async () => {
                if (!sel) return;
                const removing = Number(factor.value()) === 1;
                if (!removing) {
                  const ok = await confirmDialog({
                    title: lt('Give extra time?'),
                    text: lt('Quizzes for this student will run ×{a} as long.', { a: factor.value() }),
                    confirmLabel: lt('Give extra time'),
                  });
                  if (!ok) return;
                }
                try {
                  await api.put('/api/v1/b7/learn/extra-time', {
                    studentId: sel.value(),
                    factor: Number(factor.value()),
                    reason: reason.value(),
                    days: Number(days.value()) || undefined,
                  });
                  toast(removing ? lt('Extra time removed.') : lt('Extra time saved.'));
                  loadList();
                } catch (e) {
                  toast(problemText(e), { tone: 'error' });
                }
              },
              { kind: 'primary' },
            ),
          ),
        ),
      ),
      stop() {},
    };
  };

  // ---- Grade bands
  const bands = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const edit = h('div', { class: 'stack' });
    const draw = async (fresh = false) => {
      clear(out).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await bandsOf(cohortId, fresh);
        const t = r.thresholds;
        const total = r.rows.length || 1;
        clear(out).append(
          figures([
            { label: lt('Distinction from'), value: percent(t.distinction) },
            { label: lt('Credit from'), value: percent(t.credit) },
            { label: lt('Pass from'), value: percent(t.pass) },
            { label: lt('Students'), value: r.rows.length },
          ]),
          ...['distinction', 'credit', 'pass', 'fail', 'no result'].map(k =>
            bar(BAND[k], r.counts[k] || 0, {
              max: total,
              text: lt('{a} student(s)', { a: r.counts[k] || 0 }),
              tone: k === 'fail' ? 'bad' : k === 'no result' ? 'warn' : 'ok',
            }),
          ),
          rowsTable(
            [...r.rows].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1)),
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Graded quizzes'), get: x => x.quizzes, align: 'end' },
              { label: lt('Average'), get: x => (x.avg == null ? '—' : percent(x.avg)), align: 'end' },
              {
                label: lt('Band'),
                get: x => chip(BAND[x.band] || x.band, BAND_TONE[x.band] || 'neutral', 'flag'),
              },
            ],
          ),
        );
        clear(edit);
        if (admin) {
          const d = textField(lt('Distinction from (%)'), {
            type: 'number',
            value: String(t.distinction),
            min: 1,
            max: 100,
          });
          const c = textField(lt('Credit from (%)'), {
            type: 'number',
            value: String(t.credit),
            min: 1,
            max: 100,
          });
          const p = textField(lt('Pass from (%)'), {
            type: 'number',
            value: String(t.pass),
            min: 1,
            max: 100,
          });
          edit.append(
            card(
              lt('Change the bands'),
              h(
                'div',
                { class: 'stack' },
                h('p', { class: 'muted' }, lt('These cut-offs apply to every cohort.')),
                h('div', { class: 'grid-3' }, d.el, c.el, p.el),
                actionButton(
                  lt('Save the bands'),
                  async () => {
                    try {
                      await api.put('/api/v1/b7/learn/bands', {
                        distinction: Number(d.value()),
                        credit: Number(c.value()),
                        pass: Number(p.value()),
                      });
                      toast(lt('Bands saved.'));
                      cache.clear();
                      draw(true);
                    } catch (e) {
                      toast(problemText(e), { tone: 'error' });
                    }
                  },
                  { kind: 'primary' },
                ),
              ),
            ),
          );
        }
      } catch (e) {
        clear(out).append(h('p', { class: 'error', role: 'alert' }, problemText(e)));
      }
    };
    listeners.push(() => draw());
    draw();
    return { el: h('div', { class: 'stack' }, chooser.el, out, edit), stop() {} };
  };

  // ---- Pass planner
  const planner = () => {
    const pick = h('div', { class: 'stack' });
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    let sel = null;
    const pass = textField(lt('Pass mark (%)'), { type: 'number', value: '50', min: 1, max: 100 });
    const done = textField(lt('Share of the unit already marked (%)'), {
      type: 'number',
      value: '40',
      min: 0,
      max: 100,
      hint: lt('How much of the final grade the finished work is worth.'),
    });
    const rest = textField(lt('Share still to come (%)'), { type: 'number', value: '60', min: 0, max: 100 });
    const load = async () => {
      try {
        const r = await bandsOf(cohortId);
        sel = selectField(
          lt('Student'),
          r.rows.map(x => ({ value: x.userId, label: x.name })),
          { value: r.rows[0]?.userId },
        );
        clear(pick).append(sel.el);
      } catch (e) {
        clear(pick).append(h('p', { class: 'error', role: 'alert' }, problemText(e)));
      }
    };
    listeners.push(load);
    load();
    const run = async () => {
      if (!sel) return;
      clear(out);
      try {
        const q = new URLSearchParams({
          studentId: sel.value(),
          passMark: pass.value(),
          doneWeight: done.value(),
          remainingWeight: rest.value(),
        });
        const { result: r } = await api.get(`/api/v1/b7/learn/pass-mark?${q}`);
        const need = r.requiredAverageOnRest;
        const tone = need == null ? 'info' : need > 100 ? 'bad' : need > 80 ? 'warn' : 'ok';
        out.append(
          verdict(
            tone,
            r.verdict,
            need == null
              ? null
              : need > 100
                ? lt('Passing is not possible with the work that is left.')
                : lt('Needs an average of {a}% on the rest.', { a: Math.round(need * 10) / 10 }),
          ),
          figures([
            { label: lt('Graded quizzes'), value: r.quizzesGraded },
            {
              label: lt('Average so far'),
              value: r.currentAverage == null ? '—' : percent(r.currentAverage),
            },
            { label: lt('Pass mark'), value: percent(r.passMark) },
            { label: lt('Needed on the rest'), value: need == null ? '—' : percent(need), tone },
          ]),
        );
      } catch (e) {
        out.append(h('p', { class: 'error', role: 'alert' }, problemText(e)));
      }
    };
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(
          lt('What does this student need to pass?'),
          h(
            'div',
            { class: 'stack' },
            chooser.el,
            pick,
            h('div', { class: 'grid-3' }, pass.el, done.el, rest.el),
            actionButton(lt('Work it out'), run, { kind: 'primary' }),
            out,
          ),
        ),
      ),
      stop() {},
    };
  };

  const tabs = [
    { id: 'bands', label: lt('Grade bands'), build: bands },
    { id: 'plan', label: lt('Pass planner'), build: planner },
  ];
  if (admin) tabs.unshift({ id: 'extra', label: lt('Extra time'), build: extra });
  const g = group(tabs, { label: lt('Learning support'), prefix: 'support' });
  body.append(g.el);
  return () => g.stop();
}
