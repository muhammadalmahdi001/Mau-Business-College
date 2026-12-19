// My certificate: a student asks for a signed attendance certificate for a unit once they have attended enough classes.
// The certificate is a file the student keeps; the college and anyone else can check it is genuine. If attendance is
// too low the screen says exactly how far off it is, rather than just refusing.
import { h, mount, clear, copyText } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { verdict, bar } from '../tools/desk/kit.js';

const say = e =>
  ({
    no_counted_classes: lt(
      'No class of this unit has been counted yet, so there is no attendance to certify. Come back after your first classes.',
    ),
    not_enrolled: lt('You are not enrolled in this unit.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function myCertificate({ root }) {
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('My certificate'),
      lede: lt('Ask for a signed certificate of attendance for a unit you are taking.'),
    }),
    body,
  );
  body.append(loading());
  let cohorts = [];
  try {
    cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  } catch (e) {
    return void clear(body).append(errorBox(e, () => location.reload()));
  }
  clear(body);
  if (!cohorts.length)
    return void body.append(
      empty({ icon: 'award', title: lt('No units yet'), text: lt('You are not enrolled in a unit.') }),
    );

  for (const c of cohorts) {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    body.append(
      card(
        `${c.course} · ${c.unit}`,
        h(
          'div',
          { class: 'stack' },
          actionButton(
            lt('Get my certificate'),
            async () => {
              clear(out);
              try {
                const r = await api.post('/api/v1/b7/credentials/issue', { cohortId: c.cohortId });
                const cred = r.credential || r;
                const text = JSON.stringify(cred, null, 2);
                out.append(
                  verdict(
                    'ok',
                    lt('Your certificate is ready.'),
                    lt('Keep this file safe. Anyone can ask the college to check it.'),
                  ),
                  h(
                    'div',
                    { class: 'row' },
                    actionButton(
                      lt('Download my certificate'),
                      async () => {
                        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
                        const a = h('a', { href: url, download: `certificate-${c.unit}.json` });
                        document.body.append(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 4000);
                      },
                      { kind: 'primary' },
                    ),
                    actionButton(lt('Copy it'), async () => (await copyText(text), toast(lt('Copied.')))),
                  ),
                  h('p', { class: 'muted small' }, lt('Certificate number: {a}', { a: cred.id || '—' })),
                );
              } catch (e) {
                const d = e.data || {};
                if (e.message === 'attendance_below_threshold' && d.required != null) {
                  out.append(
                    verdict(
                      'warn',
                      lt('Not yet: your attendance is {a}% and the certificate needs {b}%.', {
                        a: d.actual,
                        b: d.required,
                      }),
                      lt('Keep coming to class. Excused absences do not count against you.'),
                    ),
                    bar(lt('Your attendance'), d.actual, {
                      text: `${d.actual}% / ${d.required}%`,
                      tone: 'warn',
                    }),
                  );
                } else out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
    );
  }
  return null;
}
