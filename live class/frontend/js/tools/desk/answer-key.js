// Fix a wrong answer key. Shows each question with its options, which one is marked right and how many students chose
// each, so a key that most of the class "got wrong" is easy to spot. Choose the right answer, see exactly who would gain
// or lose marks and who would cross the pass mark, then apply it. Every attempt is rescored once and the change is recorded.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { checkField, textField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { verdict, bar, rowsTable, dayTime, plain } from './kit.js';

const say = e =>
  ({
    quiz_not_found: lt('That quiz could not be found.'),
    no_correct_option: lt('Choose at least one right answer.'),
    need_a_submitted_attempt: lt('Nobody has submitted this quiz yet, so there is nothing to rescore.'),
  })[e.message] || plain(e);

export default function answerKey(c, quizId) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });

  const load = async () => {
    clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const k = await c.api.get(`${S}/l7/quizzes/${quizId}/key`);
      clear(box).append(
        verdict(
          k.quiz.attempts ? 'info' : 'warn',
          lt('{a} student(s) have submitted this quiz.', { a: k.quiz.attempts }),
          k.quiz.attempts
            ? lt(
                'If a question looks wrong, a key mistake usually shows as the most popular option not being the marked one.',
              )
            : lt('You can still fix the key; nothing will be rescored yet.'),
        ),
        ...k.questions.map(q => questionCard(q, k.quiz.attempts)),
        k.history.length
          ? card(
              lt('Earlier key changes'),
              rowsTable(k.history, [
                { label: lt('When'), get: x => dayTime(x.at) },
                { label: lt('Question'), get: x => x.questionId },
                { label: lt('By'), get: x => x.by },
                { label: lt('From'), get: x => [].concat(x.from).join(', ') },
                { label: lt('To'), get: x => [].concat(x.to).join(', ') },
              ]),
              { headingLevel: 'h4' },
            )
          : null,
      );
    } catch (e) {
      clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
    }
  };

  const questionCard = (q, attempts) => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const boxes = q.options.map(o => ({ o, f: checkField(o.text, { checked: o.correct }) }));
    const popular = [...q.options].sort((a, b) => b.chosen - a.chosen)[0];
    const suspicious = attempts >= 5 && popular && !popular.correct && popular.chosen / attempts >= 0.6;
    const pick = () => boxes.filter(b => b.f.value()).map(b => b.o.id);
    const differs = () =>
      pick().slice().sort().join('|') !==
      q.options
        .filter(o => o.correct)
        .map(o => o.id)
        .sort()
        .join('|');
    const passPct = textField(lt('Pass mark (%)'), { type: 'number', value: '50', min: 0, max: 100 });
    const query = () =>
      `quizId=${quizId}&questionId=${q.id}&correct=${pick().join(',')}&passPct=${Number(passPct.value()) || 50}`;

    const preview = async () => {
      clear(out);
      if (!pick().length)
        return void out.append(
          h('p', { class: 'error', role: 'alert' }, say({ message: 'no_correct_option' })),
        );
      if (!differs()) return void out.append(verdict('info', lt('That is already the key.')));
      try {
        const r = await c.api.get(`/api/v1/b8/assess/remark/preview?${query()}`);
        const moved = r.rows.filter(x => x.before !== x.after);
        out.append(
          verdict(moved.length ? 'info' : 'ok', r.summary, lt('Nothing is changed until you apply it.')),
          moved.length
            ? rowsTable(
                moved.sort((a, b) => b.after - b.before - (a.after - a.before)),
                [
                  { label: lt('Student'), get: x => x.name },
                  { label: lt('Now'), get: x => x.before, align: 'end' },
                  { label: lt('With the new key'), get: x => x.after, align: 'end' },
                  {
                    label: lt('Pass or fail'),
                    get: x => (x.flip ? chip(lt('Changes'), 'waiting', 'alert') : ''),
                  },
                ],
              )
            : null,
          actionButton(
            lt('Apply the new key'),
            async () => {
              const ok = await confirmDialog({
                title: lt('Apply the new key?'),
                text: lt(
                  'Every submitted attempt is rescored once. {a} score(s) change. This is recorded and cannot be undone, though you can set the key again.',
                  { a: moved.length },
                ),
                confirmLabel: lt('Apply'),
                danger: true,
              });
              if (!ok) return;
              try {
                const res = await c.api.post('/api/v1/b8/assess/remark/apply', {
                  quizId,
                  questionId: q.id,
                  correct: pick().join(','),
                  passPct: Number(passPct.value()) || 50,
                });
                toast(
                  res.result.changed
                    ? lt('{a} score(s) updated.', { a: res.result.changed })
                    : lt('The key was already set.'),
                );
                load();
              } catch (e) {
                toast(say(e), { tone: 'error' });
              }
            },
            { kind: 'primary' },
          ),
        );
      } catch (e) {
        out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };

    return card(
      `${q.id.toUpperCase()}: ${q.text}`,
      h(
        'div',
        { class: 'stack' },
        suspicious
          ? verdict(
              'warn',
              lt('Most of the class chose an option that is not marked right.'),
              lt('Check that the key is correct.'),
            )
          : null,
        ...q.options.map(o =>
          bar(o.text, o.chosen, {
            max: Math.max(attempts, 1),
            text: `${o.chosen} ${o.correct ? '✓ ' + lt('marked right') : ''}`,
            tone: o.correct ? 'ok' : 'warn',
          }),
        ),
        h(
          'fieldset',
          { class: 'stack' },
          h(
            'legend',
            {},
            q.type === 'single' ? lt('The right answer should be') : lt('The right answers should be'),
          ),
          boxes.map(b => b.f.el),
        ),
        passPct.el,
        actionButton(lt('Show who would be affected'), preview),
        out,
      ),
      { headingLevel: 'h3' },
    );
  };

  load();
  return { el: box, stop() {} };
}
