// Connections: the outside systems the college links to. Today: the college LMS (which websites a trainer may link to
// from a class, and the address pattern that turns a plain lesson number into a link).
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { run } from '../../tools/kit.js';

export default async function connections({ root }) {
  const box = h('div');
  const load = () =>
    run(
      box,
      () => api.get('/api/v1/b12/lms/config'),
      r => {
        const origins = h('textarea', { class: 'input', rows: '3', 'aria-label': lt('Approved websites') });
        origins.value = (r.result.origins || []).join(', ');
        const template = h('input', {
          class: 'input',
          type: 'text',
          value: r.result.template || '',
          placeholder: 'https://lms.example.ac.ke/lesson/{id}',
          'aria-label': lt('Lesson address pattern'),
        });
        box.append(
          h(
            'div',
            { class: 'stack' },
            h(
              'label',
              { class: 'field' },
              h('span', { class: 'field-label' }, lt('Approved websites, separated by commas')),
              origins,
              h(
                'span',
                { class: 'hint' },
                lt(
                  'Only these websites can be linked from a class. Use the full start of the address, such as https://lms.example.ac.ke',
                ),
              ),
            ),
            h(
              'label',
              { class: 'field' },
              h('span', { class: 'field-label' }, lt('Lesson address pattern (optional)')),
              template,
              h(
                'span',
                { class: 'hint' },
                lt('Write {id} where the lesson number goes. Trainers can then type just the number.'),
              ),
            ),
            actionButton(
              lt('Save'),
              async () => {
                try {
                  await api.put('/api/v1/b12/lms/config', {
                    origins: origins.value.trim(),
                    template: template.value.trim(),
                  });
                  toast(lt('LMS setup saved'), { tone: 'success' });
                  box.replaceChildren();
                  load();
                } catch (e) {
                  toast(e.plain || e.message, { tone: 'error' });
                }
              },
              { kind: 'primary' },
            ),
          ),
        );
      },
    );
  root.append(
    card(
      lt('College LMS'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'Trainers can attach lessons from the college LMS to a class. Students open them from the class page.',
          ),
        ),
        box,
      ),
    ),
  );
  await load();
}
