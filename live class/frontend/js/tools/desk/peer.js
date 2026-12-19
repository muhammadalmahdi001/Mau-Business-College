// Class desk, "Peer review": set a short writing task, close writing and hand the answers out for classmates to rate,
// watch the reviews come in, then release the anonymous feedback. Students never see who reviewed them, and nobody
// reviews their own answer.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, textArea, selectField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { figures, verdict, bar, rowsTable, plain } from './kit.js';

const PHASE = {
  writing: lt('Students are writing'),
  reviewing: lt('Students are reviewing'),
  released: lt('Feedback released'),
};
const TONE = { writing: 'info', reviewing: 'waiting', released: 'covered' };
const say = e =>
  ({
    need_three_submissions: lt(
      'At least 3 students must have submitted before review can start. Only {a} have.',
      { a: e.data?.have ?? 0 },
    ),
    already_started: lt('Review has already started.'),
    not_reviewing: lt('Review is not running.'),
  })[e.message] || plain(e);

export default function peer(c) {
  const S = `/api/v1/sessions/${c.sid}/l7/peer`;
  const wrap = h('div', { class: 'stack' });
  const list = h('div', { class: 'stack', 'aria-live': 'polite' });
  let timer = null;

  const load = async () => {
    try {
      const r = await c.api.get(S);
      clear(list);
      if (!r.activities.length)
        list.append(verdict('info', lt('No peer review has been set in this class.'), lt('Set one below.')));
      for (const a of r.activities) list.append(await activityCard(a));
    } catch (e) {
      clear(list).append(h('p', { class: 'error', role: 'alert' }, say(e)));
    }
  };

  const activityCard = async a => {
    const o = await c.api.get(`${S}/${a.id}/overview`);
    const done = o.reviewsTotal ? Math.round((100 * o.reviewsDone) / o.reviewsTotal) : 0;
    const act = h('div', { class: 'row' });
    if (a.status === 'writing')
      act.append(
        actionButton(
          lt('Close writing and start review'),
          async () => {
            const ok = await confirmDialog({
              title: lt('Start the review round?'),
              text: lt(
                'Nobody can change their answer after this. Each student is given {a} classmates’ answers to rate.',
                { a: a.reviewsEach },
              ),
              confirmLabel: lt('Start review'),
            });
            if (!ok) return;
            try {
              const r = await c.api.post(`${S}/${a.id}/start-review`, {});
              toast(lt('{a} reviews handed out.', { a: r.assigned }));
              load();
            } catch (e) {
              toast(say(e), { tone: 'error' });
            }
          },
          { kind: 'primary' },
        ),
      );
    if (a.status === 'reviewing')
      act.append(
        actionButton(
          lt('Release the feedback'),
          async () => {
            const ok = await confirmDialog({
              title: lt('Release the feedback?'),
              text:
                o.reviewsDone < o.reviewsTotal
                  ? lt('{a} review(s) are not finished yet. Students will see only the finished ones.', {
                      a: o.reviewsTotal - o.reviewsDone,
                    })
                  : lt('Every student will see the ratings and comments about their answer, without names.'),
              confirmLabel: lt('Release'),
            });
            if (!ok) return;
            await c.api.post(`${S}/${a.id}/release`, {});
            toast(lt('Feedback released.'));
            load();
          },
          { kind: 'primary' },
        ),
      );
    return card(
      a.title,
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row' },
          chip(PHASE[a.status], TONE[a.status], 'flag'),
          chip(lt('{a} answers in', { a: o.rows.length }), 'neutral', 'edit'),
        ),
        h('p', {}, a.prompt),
        h(
          'p',
          { class: 'muted small' },
          lt('Rated on: {a}. Scores run from 1 (weak) to 4 (strong).', {
            a: a.criteria.map(x => x.name).join(', '),
          }),
        ),
        a.status !== 'writing'
          ? bar(lt('Reviews finished'), done, {
              text: `${o.reviewsDone} / ${o.reviewsTotal}`,
              tone: done < 100 ? 'warn' : 'ok',
            })
          : null,
        o.notSubmitted.length && a.status === 'writing'
          ? h('p', { class: 'muted' }, lt('Not written yet: {a}', { a: o.notSubmitted.join(', ') }))
          : null,
        a.status !== 'writing'
          ? rowsTable(o.rows, [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Words'), get: x => x.words, align: 'end' },
              { label: lt('Reviews given'), get: x => `${x.given} / ${x.toGive}`, align: 'end' },
              { label: lt('Reviews received'), get: x => x.received, align: 'end' },
              { label: lt('Average rating'), get: x => (x.average == null ? '—' : x.average), align: 'end' },
              {
                label: lt('Reviewers disagree'),
                get: x => (x.spread != null && x.spread >= 1.5 ? chip(lt('A lot'), 'waiting', 'alert') : ''),
              },
            ])
          : null,
        act,
      ),
      { headingLevel: 'h3' },
    );
  };

  const title = textField(lt('Title'), {
    placeholder: lt('For example: Explain an inner join'),
    maxlength: 100,
  });
  const prompt = textArea(lt('What should students write?'), {
    rows: 3,
    hint: lt('Keep it to a short answer that can be written in a few minutes.'),
  });
  const crit = textArea(lt('What should reviewers rate? One thing per line'), {
    rows: 3,
    hint: lt('Up to 5. For example: Accuracy, Clarity.'),
    placeholder: 'Accuracy\nClarity',
  });
  const each = selectField(
    lt('How many answers each student reviews'),
    [1, 2, 3].map(n => ({ value: n, label: String(n) })),
    { value: 2 },
  );
  const out = h('div', { 'aria-live': 'polite' });

  wrap.append(
    list,
    card(
      lt('Set a peer review'),
      h(
        'div',
        { class: 'stack' },
        title.el,
        prompt.el,
        crit.el,
        each.el,
        actionButton(
          lt('Start it'),
          async () => {
            clear(out);
            const criteria = crit
              .value()
              .split(/\n+/)
              .map(x => x.trim())
              .filter(Boolean);
            try {
              await c.api.post(S, {
                title: title.value(),
                prompt: prompt.value(),
                criteria,
                reviewsEach: Number(each.value()),
              });
              toast(lt('Students can now write their answers.'));
              load();
            } catch (e) {
              out.append(
                h(
                  'p',
                  { class: 'error', role: 'alert' },
                  e.status === 400
                    ? lt('Give a title, a task of at least a sentence, and 1 to 5 things to rate.')
                    : say(e),
                ),
              );
            }
          },
          { kind: 'primary' },
        ),
        out,
      ),
    ),
  );
  load();
  timer = setInterval(load, 30000);
  return { el: wrap, stop: () => clearInterval(timer) };
}
