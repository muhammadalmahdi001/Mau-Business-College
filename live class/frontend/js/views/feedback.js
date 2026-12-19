// After a class: a short survey about clarity, pace and technology, written so the answer can be used to improve the class.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { textArea } from '../ui/field.js';
import { actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { loading, errorBox } from '../ui/empty.js';
import { toast } from '../ui/toast.js';
import { navigate } from '../core/router.js';

import { lt } from '../learn/i18n.js';
const WORDS = () => [lt('Not at all'), lt('A little'), lt('Mostly'), lt('Yes'), lt('Completely')];

export default async function feedback({ root, params }) {
  const S = `/api/v1/sessions/${params.sid}`;
  const body = h('div', {}, loading());
  root.append(
    pageHead({
      title: lt('How was the class?'),
      lede: lt('Three quick questions. Your answers help the trainer, not rank you.'),
      crumbs: [{ label: lt('Class'), href: `#/classes/${params.sid}` }, { label: lt('Feedback') }],
    }),
    body,
  );
  try {
    const form = await api.get(`${S}/feedback/form`);
    if (!form.available) {
      mount(body, banner('info', lt('Feedback opens when the class ends'), null));
      return;
    }
    if (form.submitted) {
      mount(
        body,
        banner('covered', lt('Thank you. Your feedback was sent.'), null),
        h(
          'a',
          { class: 'btn btn-secondary', href: `#/classes/${params.sid}/summary` },
          lt('Back to the summary'),
        ),
      );
      return;
    }
    const values = {};
    const rating = q => {
      const name = 'r-' + q.id;
      return h(
        'fieldset',
        {},
        h('legend', {}, q.text),
        h(
          'div',
          { class: 'row', role: 'radiogroup', 'aria-label': q.text },
          [1, 2, 3, 4, 5].map(n =>
            h(
              'label',
              { class: 'option', style: { flex: '1 1 110px' } },
              h('input', {
                type: 'radio',
                name,
                value: n,
                onchange: () => {
                  values[q.id] = n;
                },
              }),
              h('span', {}, `${n} · ${WORDS()[n - 1]}`),
            ),
          ),
        ),
      );
    };
    const comment = textArea(lt('Anything else? (optional)'), { rows: 3, maxlength: 1000 });
    const err = h('div');
    mount(
      body,
      card(
        null,
        h(
          'div',
          { class: 'stack' },
          err,
          ...form.questions.filter(q => q.scale).map(rating),
          comment.el,
          actionButton(
            'Send feedback',
            async () => {
              mount(err);
              const missing = form.questions.filter(q => q.scale && !values[q.id]);
              if (missing.length) {
                mount(
                  err,
                  banner(
                    'problem',
                    lt('Choose an answer for every question'),
                    missing.map(m => m.text).join('; '),
                  ),
                );
                return;
              }
              await api.post(`${S}/feedback`, {
                clarity: values.clarity,
                pace: values.pace,
                tech: values.tech,
                comment: comment.value() || undefined,
              });
              toast(lt('Thank you. Feedback sent.'), { tone: 'success' });
              navigate(`/classes/${params.sid}/summary`);
            },
            { kind: 'primary', icon: 'send' },
          ),
        ),
      ),
    );
  } catch (e) {
    mount(body, errorBox(e));
  }
}
