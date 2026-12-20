// Class desk, "Plan and share": keep the agenda and polls of a lesson that went well as a template, lay it into the next
// class in one step, and export what the class recorded as xAPI statements for a learning record store.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, checkField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { downloadButton } from '../kit.js';
import { panel, group, stack, figures, verdict, rowsTable, dayTime, plain } from './kit.js';

const VERB = { attended: lt('Attended'), answered: lt('Answered a poll'), completed: lt('Finished a quiz') };

export default function planning(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  // ---- Save this class as a template
  const saveCard = onSaved => {
    const title = textField(lt('Name of the template'), {
      placeholder: lt('For example: Joins, week 4'),
      maxlength: 100,
    });
    const agenda = checkField(lt('Keep the agenda'), { checked: true });
    const polls = checkField(lt('Keep the polls'), { checked: true });
    const shared = checkField(lt('Let other trainers use it'), {
      checked: false,
      hint: lt('They can apply it to their classes but cannot change it.'),
    });
    return card(
      lt('Keep this class as a template'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'Saves the agenda items and the polls you have made in this class so you can reuse them. Marks and answers are never saved.',
          ),
        ),
        title.el,
        agenda.el,
        polls.el,
        shared.el,
        actionButton(
          lt('Save as template'),
          async () => {
            if (!title.value()) return toast(lt('Give the template a name.'), { tone: 'error' });
            try {
              const r = await c.api.post(`${S}/l7/templates`, {
                title: title.value(),
                shared: shared.value(),
                includeAgenda: agenda.value(),
                includePolls: polls.value(),
              });
              toast(
                lt('Saved: {a} agenda item(s) and {b} poll(s).', {
                  a: r.template.agenda.length,
                  b: r.template.polls.length,
                }),
              );
              title.set?.('');
              onSaved();
            } catch (e) {
              toast(
                e.status === 409
                  ? lt('There is nothing to save yet. Add agenda items or polls first.')
                  : plain(e),
                { tone: 'error' },
              );
            }
          },
          { kind: 'primary' },
        ),
      ),
    );
  };

  // ---- Templates you can use
  const library = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const load = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await c.api.get('/api/v1/l7/templates');
        clear(box);
        if (!r.templates.length)
          return void box.append(
            verdict('info', lt('No templates yet.'), lt('Save one from this class above.')),
          );
        for (const t of r.templates) box.append(templateCard(t, load));
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, plain(e)));
      }
    };
    load();
    return { box, load };
  };

  const templateCard = (t, reload) => {
    const result = h('div', { 'aria-live': 'polite' });
    const share = t.mine ? checkField(lt('Other trainers can use this'), { checked: t.shared }) : null;
    share?.input.addEventListener('change', async () => {
      try {
        await c.api.patch(`/api/v1/l7/templates/${t.id}`, { shared: share.value() });
        toast(share.value() ? lt('Shared with other trainers.') : lt('Now only you can use it.'));
      } catch (e) {
        share.set(!share.value());
        toast(plain(e), { tone: 'error' });
      }
    });
    return card(
      t.title,
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row' },
          t.mine
            ? chip(lt('Yours'), 'info', 'user')
            : chip(lt('From {a}', { a: t.owner }), 'neutral', 'users'),
          t.shared ? chip(lt('Shared'), 'covered', 'check') : null,
          h(
            'span',
            { class: 'muted small' },
            lt('Saved {a}. Used {b} time(s).', { a: dayTime(t.createdAt), b: t.uses }),
          ),
        ),
        t.agenda.length
          ? h(
              'div',
              {},
              h('h4', {}, lt('Agenda')),
              h(
                'ol',
                { class: 'rows' },
                t.agenda.map(i =>
                  h(
                    'li',
                    {},
                    h('div', { class: 'grow' }, i.title),
                    h('span', { class: 'muted' }, lt('{a} min', { a: i.minutes })),
                  ),
                ),
              ),
            )
          : null,
        t.polls.length
          ? h(
              'div',
              {},
              h('h4', {}, lt('Polls')),
              h(
                'ul',
                { class: 'rows' },
                t.polls.map(p =>
                  h(
                    'li',
                    {},
                    h(
                      'div',
                      { class: 'grow' },
                      h('div', { class: 'title' }, p.title),
                      h('div', { class: 'sub' }, `${p.options.join(' · ')}`),
                    ),
                  ),
                ),
              ),
            )
          : null,
        share?.el,
        result,
        h(
          'div',
          { class: 'row' },
          actionButton(
            lt('Use in this class'),
            async () => {
              const ok = await confirmDialog({
                title: lt('Use “{a}” in this class?', { a: t.title }),
                text: lt(
                  'Its agenda items are added after yours and its polls are made as drafts. Nothing you already have is changed or removed.',
                ),
                confirmLabel: lt('Use it'),
              });
              if (!ok) return;
              try {
                const r = await c.api.post(`${S}/l7/templates/${t.id}/apply`, {});
                clear(result).append(
                  verdict(
                    r.agendaItemsAdded + r.pollsCreated ? 'ok' : 'info',
                    lt('{a} agenda item(s) added and {b} poll(s) made.', {
                      a: r.agendaItemsAdded,
                      b: r.pollsCreated,
                    }),
                    r.skipped ? lt('{a} were already here or could not be made.', { a: r.skipped }) : null,
                  ),
                );
                reload();
              } catch (e) {
                clear(result).append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    e.status === 409 ? lt('This class is over.') : plain(e),
                  ),
                );
              }
            },
            { kind: 'primary' },
          ),
          t.mine
            ? actionButton(
                lt('Delete'),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('Delete “{a}”?', { a: t.title }),
                    text: lt('Classes that already used it keep what they got.'),
                    confirmLabel: lt('Delete'),
                    danger: true,
                  });
                  if (!ok) return;
                  await c.api.del(`/api/v1/l7/templates/${t.id}`);
                  reload();
                },
                { kind: 'danger' },
              )
            : null,
        ),
      ),
      { headingLevel: 'h3' },
    );
  };

  const templates = () => {
    const lib = library();
    return {
      el: h(
        'div',
        { class: 'stack' },
        saveCard(() => lib.load()),
        lib.box,
      ),
      stop() {},
    };
  };

  // ---- xAPI
  const xapi = () =>
    panel(c, {
      title: lt('Learning records (xAPI)'),
      why: lt(
        'What this class recorded, written as standard statements that learning record stores and many LMS platforms can import. Nothing is sent anywhere; you download the file and import it yourself.',
      ),
      path: `${S}/l7/xapi`,
      actions: [downloadButton(lt('Download the file (JSON)'), 'GET', `${S}/l7/xapi`, `xapi-${c.sid}.json`)],
      draw(r, box) {
        box.append(
          r.total
            ? figures([
                { label: lt('Statements'), value: r.total },
                ...Object.entries(r.counts).map(([k, n]) => ({ label: VERB[k] || k, value: n })),
              ])
            : verdict(
                'info',
                lt('Nothing to export yet.'),
                lt('Attendance, poll answers and finished quizzes appear here.'),
              ),
          r.total
            ? rowsTable(r.statements.slice(0, 50), [
                { label: lt('Who'), get: s => s.actor.name },
                { label: lt('Student number'), get: s => s.actor.account.name },
                { label: lt('What'), get: s => VERB[s.verb.display.en] || s.verb.display.en },
                { label: lt('About'), get: s => s.object.definition.name.en },
                {
                  label: lt('Result'),
                  get: s =>
                    s.result?.score
                      ? `${s.result.score.raw} / ${s.result.score.max}`
                      : s.result?.extensions
                        ? Object.values(s.result.extensions)[0]
                        : '',
                },
                { label: lt('When'), get: s => dayTime(Date.parse(s.timestamp)) },
              ])
            : null,
          r.total > 50
            ? h(
                'p',
                { class: 'muted small' },
                lt('Showing 50 of {a}. The download has all of them.', { a: r.total }),
              )
            : null,
        );
      },
    });

  return group(
    [
      { id: 'templates', label: lt('Templates'), build: templates },
      { id: 'xapi', label: lt('Learning records'), build: () => stack(xapi()) },
    ],
    { label: lt('Plan and share'), prefix: 'desk-plan' },
  );
}
