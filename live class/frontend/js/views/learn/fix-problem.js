// Fix a problem: pick what went wrong, answer a few questions, get steps that work on a phone, with links into the
// parts of the app that help. At the end the learner can copy a note for their trainer that lists what they tried.
import { h, mount, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { pageHead, card } from '../../ui/misc.js';
import { button } from '../../ui/button.js';
import { textField } from '../../ui/field.js';
import { empty } from '../../ui/empty.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { backLink } from '../../learn/common.js';
import { TOPICS, start, current, answer, back, isFix, report, search } from '../../learn/lib/troubleshoot.js';

export default async function fixProblem({ root, me, scope }) {
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('Fix a problem'),
      lede: lt('Pick what is going wrong. A few questions will lead you to the steps that usually fix it.'),
    }),
    body,
  );
  let state = null;

  function list(query = '') {
    const found = search(query);
    return found.length
      ? h(
          'div',
          { class: 'fx-grid' },
          found.map(t =>
            h(
              'button',
              {
                type: 'button',
                class: 'fx-topic',
                onclick: () => {
                  state = start(t.id);
                  draw();
                },
              },
              h('span', { class: 'icon-bubble' }, icon(t.icon)),
              h('span', { class: 'fx-title' }, lt(t.title)),
              h('span', { class: 'small muted' }, lt(t.blurb)),
            ),
          ),
        )
      : empty({
          icon: 'search',
          title: lt('No match'),
          text: lt('Try a different word, like sound, camera, quiz or attendance.'),
        });
  }

  function drawHome() {
    const out = h('div', {}, list());
    const q = textField(lt('Search problems'), {
      type: 'search',
      placeholder: lt('For example: microphone, quiz, lag'),
    });
    q.input.addEventListener(
      'input',
      debounce(() => mount(out, list(q.input.value)), 150),
    );
    mount(
      body,
      q.el,
      out,
      h(
        'p',
        { class: 'hint' },
        lt('If none of these help, tell your trainer in the class chat or by phone.'),
      ),
    );
  }

  function drawNode() {
    const node = current(state);
    const topic = TOPICS.find(t => t.id === state.topic);
    const trail = h(
      'ol',
      { class: 'fx-trail', 'aria-label': lt('Your answers so far') },
      state.path.map(p =>
        h('li', {}, h('span', { class: 'small muted' }, lt(p.question)), ' ', h('strong', {}, lt(p.answer))),
      ),
    );
    const nav = h(
      'div',
      { class: 'row wrap' },
      state.path.length
        ? button(lt('Back'), {
            icon: 'arrow-left',
            onclick: () => {
              state = back(state);
              draw();
            },
          })
        : null,
      button(lt('Start again'), {
        kind: 'tertiary',
        onclick: () => {
          state = null;
          draw();
        },
      }),
    );
    if (isFix(state)) {
      mount(
        body,
        backLink('#/fix', lt('All problems')),
        h('h2', {}, lt(topic.title)),
        state.path.length ? trail : null,
        card(
          lt(node.fix),
          h(
            'div',
            { class: 'stack' },
            h(
              'ol',
              { class: 'fx-steps' },
              node.steps.map(s => h('li', {}, lt(s))),
            ),
            node.actions?.length
              ? h(
                  'div',
                  { class: 'row wrap' },
                  node.actions.map(a => h('a', { class: 'btn btn-secondary', href: a.href }, lt(a.label))),
                )
              : null,
          ),
          { className: 'card-accent' },
        ),
        card(
          lt('Still stuck?'),
          h(
            'div',
            { class: 'stack-sm' },
            h('p', {}, lt('Send your trainer a short note that says what you tried.')),
            button(lt('Copy a note for my trainer'), {
              icon: 'message',
              onclick: async () => {
                const text = report(state, { name: me.name });
                try {
                  await navigator.clipboard.writeText(text);
                  toast(lt('Copied. Paste it into a message to your trainer.'), { tone: 'success' });
                } catch {
                  toast(text, { ms: 20000 });
                }
              },
            }),
          ),
        ),
        nav,
      );
    } else {
      mount(
        body,
        backLink('#/fix', lt('All problems')),
        h('h2', {}, lt(topic.title)),
        state.path.length ? trail : null,
        card(
          lt(node.ask),
          h(
            'div',
            { class: 'stack-sm' },
            node.hint ? h('p', { class: 'hint' }, lt(node.hint)) : null,
            h(
              'div',
              { class: 'fx-answers', role: 'group', 'aria-label': lt(node.ask) },
              node.answers.map((a, i) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'fx-answer',
                    onclick: () => {
                      state = answer(state, i);
                      draw();
                    },
                  },
                  lt(a.label),
                  icon('chevron-right', { size: 18 }),
                ),
              ),
            ),
          ),
        ),
        nav,
      );
    }
    body.querySelector('h2')?.setAttribute('tabindex', '-1');
    body.querySelector('h2')?.focus();
  }

  function draw() {
    if (!state) return drawHome();
    drawNode();
  }
  draw();
  void scope;
}
