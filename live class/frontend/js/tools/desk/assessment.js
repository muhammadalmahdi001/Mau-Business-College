// Class desk, "Quizzes and polls": is the quiz fair, which questions to teach again, who may have copied, what happens
// to marks if a bad question is dropped, and which learning outcomes the class has met. Nothing here changes a mark;
// the only writes are outcome labels on questions.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton, button } from '../../ui/button.js';
import { selectField, textField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { num } from '../kit.js';
import answerKey from './answer-key.js';
import { panel, group, stack, figures, verdict, bar, rowsTable, percent, plain } from './kit.js';

const STATE = { open: lt('Open'), closed: lt('Closed'), draft: lt('Not opened') };

export default function assessment(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const quizzes = () => c.api.get(`${S}/quizzes`).then(r => r.quizzes || []);

  // A quiz picker above a screen. build(quizId) returns { el, stop }; changing the quiz rebuilds the screen.
  const withQuiz = (title, build, { minQuestions = 0 } = {}) => {
    const body = h('div', { class: 'stack' });
    const top = h('div', { class: 'stack' });
    let inner = null;
    const mount = id => {
      inner?.stop?.();
      clear(body);
      inner = build(id);
      body.append(inner.el);
    };
    quizzes()
      .then(list => {
        const usable = list.filter(q => q.questions >= minQuestions);
        if (!usable.length) {
          clear(top).append(
            verdict(
              'info',
              lt('This class has no quiz yet.'),
              lt('Quizzes you run in the room appear here.'),
            ),
          );
          return;
        }
        const pick = selectField(
          title,
          usable.map(q => ({
            value: q.id,
            label: `${q.title} (${STATE[q.status] || q.status}, ${lt('{a} questions', { a: q.questions })})`,
          })),
          { value: usable[0].id, onchange: v => mount(v) },
        );
        top.append(pick.el);
        mount(usable[0].id);
      })
      .catch(e => clear(top).append(h('p', { class: 'error', role: 'alert' }, plain(e))));
    return { el: h('div', { class: 'stack' }, top, body), stop: () => inner?.stop?.() };
  };

  // ---- Is the quiz fair?
  const reliability = id =>
    panel(c, {
      title: lt('Does the quiz measure the same thing throughout?'),
      why: lt(
        'A reliability figure between 0 and 1. Above 0.7 the quiz separates strong from weak students well. It needs at least 10 attempts.',
      ),
      path: `${S}/assess/reliability`,
      query: () => `quizId=${id}`,
      draw(r, box) {
        const q = r.quizzes[0];
        if (!q) return box.append(verdict('info', lt('No attempts yet.')));
        const good = q.kr20 != null && q.kr20 >= 0.7;
        box.append(
          verdict(q.kr20 == null ? 'info' : good ? 'ok' : 'warn', q.reading),
          figures([
            { label: lt('Attempts'), value: q.n },
            { label: lt('Questions'), value: q.k },
            { label: lt('Reliability'), value: q.kr20 ?? '—' },
            { label: lt('Margin of error (marks)'), value: q.sem ?? '—' },
          ]),
        );
      },
    });

  const validate = () =>
    panel(c, {
      title: lt('Mistakes in the quiz itself'),
      why: lt(
        'Checks every quiz in this class for questions with no right answer, duplicate options and other faults.',
      ),
      path: `${S}/b4/quiz-validate`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} quiz(zes), {b} question(s) checked.', { a: r.quizzes, b: r.questions })),
          r.problems.length
            ? rowsTable(r.problems, [
                { label: lt('Quiz'), get: p => p.quiz || p.title },
                { label: lt('Question'), get: p => p.qid || p.question },
                { label: lt('Problem'), get: p => p.problem || p.issue },
              ])
            : verdict('ok', lt('No faults found.')),
        );
      },
    });

  const timeFit = () =>
    panel(c, {
      title: lt('Was the time limit right?'),
      why: lt('Compares the time allowed with how long students actually took.'),
      path: `${S}/b4/quiz-time-fit`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.quizzes,
            [
              { label: lt('Quiz'), get: q => q.title },
              { label: lt('Allowed'), get: q => lt('{a} min', { a: q.limitMin }), align: 'end' },
              { label: lt('Attempts'), get: q => q.n, align: 'end' },
              { label: lt('Usual time taken'), get: q => lt('{a} min', { a: q.medianMin }), align: 'end' },
              { label: lt('Slowest 1 in 10'), get: q => lt('{a} min', { a: q.p90Min }), align: 'end' },
              { label: lt('Near the limit'), get: q => percent(q.nearLimitPct), align: 'end' },
              { label: lt('Verdict'), get: q => q.verdict },
            ],
            { emptyText: lt('No quiz has been taken yet.') },
          ),
        );
      },
    });

  const distractors = id =>
    panel(c, {
      title: lt('Do the wrong answers work?'),
      why: lt(
        'For each option: how many chose it, and how many of the top and bottom scorers did. A right answer chosen mostly by the bottom group, or a wrong one nobody picks, is a flag.',
      ),
      path: `${S}/assess/distractors`,
      query: () => `quizId=${id}`,
      draw(r, box) {
        box.append(
          rowsTable(r.options, [
            { label: lt('Question'), get: o => o.qid },
            { label: lt('Option'), get: o => o.option },
            { label: lt('Right'), get: o => o.correct },
            { label: lt('Everyone'), get: o => o.all, align: 'end' },
            { label: lt('Top scorers'), get: o => o.high, align: 'end' },
            { label: lt('Bottom scorers'), get: o => o.low, align: 'end' },
            { label: lt('Flag'), get: o => (o.flag ? chip(o.flag, 'waiting', 'alert') : '') },
          ]),
        );
      },
    });

  const fairness = () =>
    withQuiz(lt('Quiz'), id => stack(reliability(id), distractors(id), validate(), timeFit()));

  // ---- Marks: grades, corrected scores, rescoring
  const boundaries = id =>
    panel(c, {
      title: lt('How many would get each grade?'),
      why: lt('Compares grade boundary schemes on this quiz. A proposal only: no grade is published.'),
      path: `${S}/assess/boundaries`,
      query: () => `quizId=${id}`,
      missing: lt('This quiz needs at least 3 submitted attempts.'),
      draw(r, box) {
        box.append(
          h('p', { class: 'muted' }, lt('{a} attempts.', { a: r.n })),
          rowsTable(r.schemes, [
            { label: lt('Scheme'), get: s => s.scheme },
            { label: lt('Cut marks (A / B / C / D)'), get: s => s.cuts },
            ...['A', 'B', 'C', 'D', 'E'].map(g => ({ label: g, get: s => s[g], align: 'end' })),
          ]),
          r.note ? h('p', { class: 'muted small' }, r.note) : null,
        );
      },
    });

  const corrected = id =>
    panel(c, {
      title: lt('Scores corrected for guessing'),
      why: lt(
        'Takes a mark off for a wrong single-answer question, so a lucky guess is worth less than knowing the answer.',
      ),
      path: `${S}/b7/corrected-scores`,
      query: () => `quizId=${id}`,
      draw(r, box) {
        box.append(
          rowsTable(
            [...r.rows].sort((a, b) => b.corrected - a.corrected),
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Right'), get: x => x.right, align: 'end' },
              { label: lt('Wrong'), get: x => x.wrong, align: 'end' },
              { label: lt('Left blank'), get: x => x.blank, align: 'end' },
              { label: lt('Raw score'), get: x => x.raw, align: 'end' },
              { label: lt('Corrected'), get: x => x.corrected, align: 'end' },
              { label: lt('Change'), get: x => x.gain, align: 'end' },
            ],
          ),
        );
      },
    });

  const rescore = id => {
    const drop = textField(lt('Questions to leave out (for example q2, q5)'), {
      hint: lt('Use the question numbers from the quiz.'),
    });
    const out = h('div', { class: 'stack' });
    const run = async () => {
      clear(out);
      const ids = drop
        .value()
        .split(/[,\s]+/)
        .filter(Boolean)
        .join(',');
      if (!ids)
        return void out.append(
          h('p', { class: 'error', role: 'alert' }, lt('Write at least one question number.')),
        );
      try {
        const r = await c.api.get(`${S}/b4/rescore?quizId=${id}&drop=${encodeURIComponent(ids)}`);
        const moved = r.students.filter(s => s.delta !== 0);
        out.append(
          verdict(
            moved.length ? 'info' : 'ok',
            lt('Leaving out {a}: {b} student(s) would change.', { a: r.dropped.join(', '), b: moved.length }),
            lt('Nothing is changed in the real marks. This is only a preview.'),
          ),
          rowsTable(
            [...r.students].sort((a, b) => b.delta - a.delta),
            [
              { label: lt('Student'), get: s => s.name },
              { label: lt('Now'), get: s => percent(s.oldPct), align: 'end' },
              { label: lt('Without those questions'), get: s => percent(s.newPct), align: 'end' },
              { label: lt('Change'), get: s => (s.delta > 0 ? `+${s.delta}` : s.delta), align: 'end' },
            ],
          ),
        );
      } catch (e) {
        const why = {
          no_questions_to_drop: lt('None of those question numbers are in this quiz.'),
          need_8_submitted_attempts: lt('At least 8 students must have submitted.'),
        }[e.data?.error || e.message];
        out.append(h('p', { class: 'error', role: 'alert' }, why || plain(e)));
      }
    };
    return {
      el: card(
        lt('What if a question were thrown out?'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('See how every student’s percentage would change if a faulty question did not count.'),
          ),
          h('div', { class: 'row' }, drop.el, actionButton(lt('Show the effect'), run, { kind: 'primary' })),
          out,
        ),
      ),
    };
  };

  const marks = () => withQuiz(lt('Quiz'), id => stack(boundaries(id), corrected(id), rescore(id)));

  // ---- Who may have copied
  const rings = id => {
    const min = num(lt('Wrong answers in common to count as a match'), { value: 3, min: 2, max: 20 });
    const out = h('div', { class: 'stack' });
    let cur = null;
    const load = () => {
      cur?.stop();
      clear(out);
      cur = panel(c, {
        title: lt('Groups with the same wrong answers'),
        why: lt(
          'Students who gave the same unusual wrong answers. Matching wrong answers can happen by chance, so treat a group as a reason to talk to the students, not as proof.',
        ),
        path: `${S}/b7/copy-rings`,
        query: () => `quizId=${id}&minShared=${min.value() || 3}`,
        draw(r, box) {
          box.append(
            r.rings.length
              ? verdict('warn', lt('{a} group(s) found.', { a: r.rings.length }))
              : verdict('ok', lt('No groups found.')),
            rowsTable(r.rings, [
              { label: lt('Students'), get: x => x.names },
              { label: lt('In the group'), get: x => x.size, align: 'end' },
            ]),
            r.note ? h('p', { class: 'muted small' }, r.note) : null,
          );
        },
      });
      out.append(cur.el);
    };
    load();
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(
          lt('Match strictness'),
          h('div', { class: 'row' }, min.el, button(lt('Check again'), { kind: 'primary', onclick: load })),
        ),
        out,
      ),
      stop: () => cur?.stop(),
    };
  };

  const similarity = () =>
    panel(c, {
      title: lt('Pairs with very similar answers'),
      why: lt('Written answers that are almost the same word for word.'),
      path: `${S}/assess/similarity`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.pairs,
            [
              { label: lt('Student'), get: p => p.a || p.names?.[0] },
              { label: lt('Student'), get: p => p.b || p.names?.[1] },
              { label: lt('Question'), get: p => p.question || p.qid },
              { label: lt('How alike'), get: p => percent(p.similarityPct ?? p.pct), align: 'end' },
            ],
            { emptyText: lt('No pair stands out.') },
          ),
          r.note ? h('p', { class: 'muted small' }, r.note) : null,
        );
      },
    });

  const timing = () =>
    panel(c, {
      title: lt('Finished far too fast'),
      why: lt(
        'Attempts much quicker than the class usually takes, which can mean guessing or answers shared in advance.',
      ),
      path: `${S}/assess/timing`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} attempt(s) looked at.', { a: r.scannedAttempts })),
          rowsTable(
            r.flagged,
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Quiz'), get: x => x.quiz },
              { label: lt('Seconds taken'), get: x => x.seconds, align: 'end' },
              { label: lt('Class usually takes'), get: x => x.medianSeconds, align: 'end' },
              { label: lt('Score'), get: x => x.score, align: 'end' },
              { label: lt('Seconds per question'), get: x => x.perQuestion, align: 'end' },
            ],
            { emptyText: lt('Nobody finished suspiciously fast.') },
          ),
          r.note ? h('p', { class: 'muted small' }, r.note) : null,
        );
      },
    });

  const integrity = () => withQuiz(lt('Quiz'), id => stack(rings(id), similarity(), timing()));

  // ---- Learning outcomes
  const outcomes = () => {
    const p = panel(c, {
      title: lt('Which outcomes has the class met?'),
      why: lt(
        'Questions can be labelled with the outcome they test. This shows how many students have mastered each outcome.',
      ),
      path: `${S}/assess/outcomes`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} question(s) have an outcome label.', { a: r.tagged })),
          rowsTable(
            r.outcomes,
            [
              { label: lt('Outcome'), get: o => o.outcome },
              { label: lt('Questions'), get: o => o.questions, align: 'end' },
              { label: lt('Students'), get: o => o.students, align: 'end' },
              { label: lt('Mastered'), get: o => o.mastered, align: 'end' },
              { label: lt('Average'), get: o => percent(o.avgPct), align: 'end' },
            ],
            { emptyText: lt('No question has an outcome label yet. Label them below.') },
          ),
        );
      },
    });
    return p;
  };

  const labeller = (refresh, id) => {
    const out = h('div', { class: 'stack' });
    const word = textField(lt('Outcome name'), {
      hint: lt('For example: reading data with SELECT. Leave empty to remove a label.'),
    });
    const qsel = h('div', { class: 'stack' });
    quizzes()
      .then(list => {
        const q = list.find(x => x.id === id);
        const names = q ? Array.from({ length: q.questions }, (_, i) => `q${i + 1}`) : [];
        const pick = selectField(
          lt('Question'),
          names.map(n => ({ value: n, label: n.replace('q', lt('Question') + ' ') })),
          { value: names[0] },
        );
        qsel.append(pick.el);
        qsel.pick = pick;
      })
      .catch(() => {});
    return card(
      lt('Label a question with an outcome'),
      h(
        'div',
        { class: 'stack' },
        qsel,
        word.el,
        actionButton(
          lt('Save label'),
          async () => {
            const qid = qsel.pick?.value();
            if (!qid) return;
            await c.api.put(`${S}/assess/outcomes`, { quizId: id, qid, outcome: word.value() || '' });
            toast(lt('Label saved.'));
            refresh();
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  };

  const outcomeScreen = () =>
    withQuiz(lt('Quiz to label'), id => {
      const o = outcomes();
      const l = labeller(() => o.reload(), id);
      const rt = reteach();
      return { el: h('div', { class: 'stack' }, o.el, l, rt.el), stop: () => (o.stop(), rt.stop()) };
    });

  const reteach = () => {
    const below = num(lt('Teach again if fewer than this % got it right'), { value: 60, min: 1, max: 100 });
    const out = h('div', { class: 'stack' });
    let cur = null;
    const load = () => {
      cur?.stop();
      clear(out);
      cur = panel(c, {
        title: lt('What to teach again'),
        why: lt('Questions most of the class got wrong, with the answer most of them chose instead.'),
        path: `${S}/assess/reteach`,
        query: () => `belowPct=${below.value() || 60}`,
        draw(r, box) {
          box.append(
            r.questions.length
              ? rowsTable(r.questions, [
                  { label: lt('Question'), get: q => q.text },
                  { label: lt('Got it right'), get: q => percent(q.pct), align: 'end' },
                  { label: lt('Most chose'), get: q => q.topWrong },
                  { label: lt('How many'), get: q => q.topWrongN, align: 'end' },
                ])
              : verdict('ok', lt('Every question was understood by most of the class.')),
            r.outcomes.length
              ? h(
                  'div',
                  {},
                  h('h4', {}, lt('Outcomes')),
                  ...r.outcomes.map(o =>
                    bar(o.outcome, o.masteredPct, {
                      text: lt('{a}% mastered, {b} students', { a: o.masteredPct, b: o.students }),
                      tone: o.masteredPct < 50 ? 'warn' : 'ok',
                    }),
                  ),
                )
              : null,
          );
        },
      });
      out.append(cur.el);
    };
    load();
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(
          lt('How strict?'),
          h('div', { class: 'row' }, below.el, button(lt('Check again'), { kind: 'primary', onclick: load })),
        ),
        out,
      ),
      stop: () => cur?.stop(),
    };
  };

  const coverage = () =>
    panel(c, {
      title: lt('Are all outcomes taught?'),
      why: lt(
        'Compares the class’s declared outcomes with what the agenda, polls and quizzes actually covered.',
      ),
      path: `${S}/b4/outcome-coverage`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.outcomes,
            [
              { label: lt('Outcome'), get: o => o.outcome || o.text },
              { label: lt('Covered by'), get: o => o.coveredBy || o.where || '' },
              {
                label: lt('State'),
                get: o =>
                  o.covered
                    ? chip(lt('Covered'), 'covered', 'check')
                    : chip(lt('Not covered'), 'waiting', 'alert'),
              },
            ],
            { emptyText: lt('This class has no declared outcomes.') },
          ),
          r.stray ? h('p', { class: 'muted' }, lt('Not matching any outcome: {a}', { a: r.stray })) : null,
        );
      },
    });

  const competency = () =>
    panel(c, {
      title: lt('Competent or not yet competent'),
      why: lt('For competency-based units: each student’s outcomes met, with what is still outstanding.'),
      path: `${S}/b7/competency`,
      draw(r, box) {
        box.append(
          verdict('info', r.summary),
          rowsTable(r.rows, [
            { label: lt('Student'), get: x => x.name },
            { label: lt('Outcomes met'), get: x => x.competent, align: 'end' },
            { label: lt('Attempts'), get: x => x.attempts, align: 'end' },
            { label: lt('Still outstanding'), get: x => x.outstanding },
            {
              label: lt('Unit'),
              get: x => chip(x.unit, x.unit === 'Competent' ? 'covered' : 'neutral', 'info'),
            },
          ]),
        );
      },
    });

  const goals = () => stack(coverage(), competency());

  // ---- Polls
  const pollTools = () =>
    stack(
      panel(c, {
        title: lt('Polls with wording problems'),
        why: lt('Checks polls for leading wording, duplicate options and missing correct answers.'),
        path: `${S}/b4/poll-lint`,
        draw(r, box) {
          box.append(
            h('p', {}, lt('{a} poll(s) checked.', { a: r.polls })),
            r.problems.length
              ? rowsTable(r.problems, [
                  { label: lt('Poll'), get: p => p.poll || p.title },
                  { label: lt('Problem'), get: p => p.problem || p.issue },
                ])
              : verdict('ok', lt('No wording problems.')),
          );
        },
      }),
      panel(c, {
        title: lt('How hard to read'),
        why: lt('Questions and polls that are long or full of difficult words for the cohort.'),
        path: `${S}/b4/readability`,
        draw(r, box) {
          box.append(
            rowsTable(
              r.items,
              [
                { label: lt('Item'), get: x => x.text || x.title },
                { label: lt('Words'), get: x => x.words, align: 'end' },
                { label: lt('Reading level'), get: x => x.level ?? x.grade, align: 'end' },
                { label: lt('Advice'), get: x => x.advice || '' },
              ],
              { emptyText: lt('Everything is easy to read.') },
            ),
          );
        },
      }),
    );

  return group(
    [
      { id: 'fair', label: lt('Is it fair?'), build: fairness },
      { id: 'marks', label: lt('Marks'), build: marks },
      { id: 'integrity', label: lt('Copying and speed'), build: integrity },
      { id: 'outcomes', label: lt('Outcomes and teaching again'), build: outcomeScreen },
      { id: 'goals', label: lt('Coverage and competency'), build: goals },
      { id: 'polls', label: lt('Poll wording'), build: pollTools },
      {
        id: 'key',
        label: lt('Fix an answer key'),
        build: () => withQuiz(lt('Quiz'), id => answerKey(c, id)),
      },
    ],
    { label: lt('Quizzes and polls'), prefix: 'desk-assess' },
  );
}
