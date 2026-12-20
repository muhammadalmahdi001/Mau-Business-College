// Attendance certificates: give a student a signed certificate once they have attended enough, check any certificate
// someone presents, and withdraw one that was issued by mistake. A certificate is a signed file; anyone can check it
// here without signing in because the check only needs the file itself.
import { h, clear, copyText } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { selectField, textField, textArea } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, verdict, figures } from '../../tools/desk/kit.js';

const REASON = {
  signature_mismatch: lt(
    'The signature does not match. The file was changed after it was issued, or it did not come from this college.',
  ),
  no_proof: lt('The file has no signature.'),
  unknown_credential: lt('This college has no record of issuing it.'),
  revoked: lt('It was issued, but has since been withdrawn.'),
  malformed: lt('The file could not be read. Paste the whole certificate file.'),
  credential_required: lt('Paste the certificate file first.'),
};
const say = e =>
  ({
    no_counted_classes: lt(
      'No class of this cohort has been counted yet, so there is no attendance to certify.',
    ),
    not_enrolled: lt('That student is not enrolled in this cohort.'),
    studentId_required: lt('Choose a student.'),
    attendance_below_threshold: lt('Attendance is {a}%. The certificate needs {b}%.', { a: '', b: '' }),
    credential_not_found: lt('No certificate has that number.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function certificates({ root, me }) {
  const admin = me?.role === 'admin';
  let cohorts = [];
  try {
    cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  } catch {
    cohorts = [];
  }

  const issue = () => {
    if (!cohorts.length) return { el: verdict('info', lt('There are no cohorts yet.')), stop() {} };
    const cohort = selectField(
      lt('Cohort'),
      cohorts.map(c => ({ value: c.cohortId, label: `${c.course} · ${c.unit}` })),
      { value: cohorts[0].cohortId, onchange: loadStudents },
    );
    const holder = h('div', { class: 'stack' });
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    let student = null;
    async function loadStudents() {
      clear(holder).append(h('p', { class: 'muted' }, lt('Loading students…')));
      try {
        const r = await api.get(`/api/v1/b7/learn/bands?cohortId=${encodeURIComponent(cohort.value())}`);
        student = selectField(
          lt('Student'),
          r.rows.map(x => ({ value: x.userId, label: x.name })),
          { value: r.rows[0]?.userId },
        );
        clear(holder).append(student.el);
      } catch (e) {
        clear(holder).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    }
    loadStudents();
    return {
      el: card(
        lt('Issue a certificate'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'The student must be enrolled and have enough attendance. The certificate is a signed file you can give them.',
            ),
          ),
          cohort.el,
          holder,
          actionButton(
            lt('Issue the certificate'),
            async () => {
              clear(out);
              if (!student)
                return void out.append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    lt('The students are still loading. Try again in a moment.'),
                  ),
                );
              try {
                const r = await api.post('/api/v1/b7/credentials/issue', {
                  cohortId: cohort.value(),
                  studentId: student.value(),
                });
                const cred = r.credential || r;
                const text = JSON.stringify(cred, null, 2);
                out.append(
                  verdict(
                    'ok',
                    lt('Certificate issued.'),
                    lt('Give the student this file. Anyone can check it on the Check tab.'),
                  ),
                  h(
                    'div',
                    { class: 'row' },
                    actionButton(
                      lt('Copy the certificate'),
                      async () => (await copyText(text), toast(lt('Copied.'))),
                    ),
                    actionButton(lt('Download the certificate'), async () => {
                      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
                      const a = h('a', {
                        href: url,
                        download: `certificate-${cred.id || 'attendance'}.json`,
                      });
                      document.body.append(a);
                      a.click();
                      a.remove();
                      setTimeout(() => URL.revokeObjectURL(url), 4000);
                    }),
                  ),
                  h('p', { class: 'muted small' }, lt('Certificate number: {a}', { a: cred.id || '—' })),
                );
              } catch (e) {
                const d = e.data || {};
                out.append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    e.message === 'attendance_below_threshold'
                      ? lt('Attendance is {a}%. The certificate needs {b}%.', { a: d.actual, b: d.required })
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
      stop() {},
    };
  };

  const check = () => {
    const paste = textArea(lt('Paste the whole certificate file'), { rows: 8 });
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    return {
      el: card(
        lt('Check a certificate'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Works for any certificate this college issued. It shows whether the file is genuine and still valid.',
            ),
          ),
          paste.el,
          actionButton(
            lt('Check it'),
            async () => {
              clear(out);
              let cred;
              try {
                cred = JSON.parse(paste.value());
              } catch {
                return void out.append(verdict('bad', REASON.malformed));
              }
              try {
                const r = await api.post('/api/v1/b7/credentials/verify', { credential: cred });
                out.append(
                  r.valid
                    ? h(
                        'div',
                        { class: 'stack' },
                        verdict('ok', lt('Genuine and valid.')),
                        figures([
                          { label: lt('Student'), value: r.subject },
                          { label: lt('Cohort'), value: r.cohort },
                          { label: lt('Issued'), value: fmtDateTime(Date.parse(r.issued)) },
                        ]),
                      )
                    : verdict('bad', lt('Not valid.'), REASON[r.reason] || r.reason),
                );
              } catch (e) {
                out.append(verdict('bad', REASON[e.message] || say(e)));
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  const withdraw = () => {
    const id = textField(lt('Certificate number'), {
      placeholder: lt('The number printed on the certificate'),
      maxlength: 80,
    });
    const out = h('div', { 'aria-live': 'polite' });
    return {
      el: card(
        lt('Withdraw a certificate'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Use this when a certificate was issued by mistake. It will then show as withdrawn when checked. This cannot be undone.',
            ),
          ),
          id.el,
          actionButton(
            lt('Withdraw it'),
            async () => {
              clear(out);
              if (!id.value())
                return void out.append(
                  h('p', { class: 'error', role: 'alert' }, lt('Write the certificate number.')),
                );
              const ok = await confirmDialog({
                title: lt('Withdraw this certificate?'),
                text: lt('Anyone who checks it from now on will be told it was withdrawn.'),
                confirmLabel: lt('Withdraw'),
                danger: true,
              });
              if (!ok) return;
              try {
                await api.post('/api/v1/b7/credentials/revoke', { id: id.value() });
                out.append(verdict('ok', lt('Withdrawn.')));
              } catch (e) {
                out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
              }
            },
            { kind: 'danger' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  const tabs = [
    { id: 'issue', label: lt('Issue'), build: issue },
    { id: 'check', label: lt('Check'), build: check },
  ];
  if (admin) tabs.push({ id: 'withdraw', label: lt('Withdraw'), build: withdraw });
  const g = group(tabs, { label: lt('Certificates'), prefix: 'cert' });
  root.append(g.el);
  return g;
}
