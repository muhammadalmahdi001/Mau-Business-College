// Data protection approvals. Two registers the law expects an organisation to keep: why each kind of personal data is
// collected (its legal basis) and where data goes outside the college (transfers to other hosts or countries).
// One administrator drafts an assessment and a different administrator approves it, so nobody signs off their own work.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDate } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, textArea, selectField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, figures, verdict, rowsTable } from '../../tools/desk/kit.js';

const BASIS = {
  consent: lt('The person agreed'),
  contract: lt('Needed to give the service they signed up for'),
  legal_obligation: lt('The law requires it'),
  vital_interests: lt('Needed to protect someone’s life'),
  public_interest: lt('A task done in the public interest'),
  legitimate_interest: lt('The college’s legitimate interest (needs a balancing test)'),
};
const SAFE = {
  adequacy_decision: lt('The destination country is recognised as protecting data well'),
  contract_clauses: lt('A contract with standard protection clauses'),
  binding_corporate_rules: lt('The host’s binding company rules'),
  explicit_consent: lt('The people involved agreed explicitly'),
  contract_necessity: lt('Needed to carry out the contract with the person'),
  none_data_stays_in_kenya: lt('None needed: the data stays in Kenya'),
};
const TONE = {
  assessed: 'covered',
  approved: 'covered',
  'awaiting approval': 'waiting',
  'review due': 'waiting',
  expired: 'problem',
  'not assessed': 'problem',
  'NO ASSESSMENT': 'problem',
};
const WORD = {
  assessed: lt('Assessed'),
  approved: lt('Approved'),
  'awaiting approval': lt('Waiting for a second administrator'),
  'review due': lt('Review due'),
  expired: lt('Expired'),
  'not assessed': lt('Not assessed'),
  'NO ASSESSMENT': lt('No assessment'),
  'in Kenya / local (note only)': lt('Stays in Kenya'),
};
const say = e =>
  ({
    second_administrator_required: lt('A different administrator must approve this.'),
    balancing_test_required: lt('This basis needs the two balancing-test answers.'),
    draft_already_open: lt('A draft for this host is already waiting.'),
    safeguard_contradicts_country: lt('“Stays in Kenya” does not fit a host outside Kenya.'),
    bad_host: lt('That is not a valid host name.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function dataProtection({ root, me }) {
  const mine = id => id && me?.id === id;

  const legal = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const out = h('div', { 'aria-live': 'polite' });
    let cats = [];
    const load = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get('/api/v1/b12/legal-basis');
        cats = r.board;
        clear(box).append(
          figures([
            { label: lt('Kinds of data'), value: r.summary.categories },
            { label: lt('Assessed'), value: r.summary.assessed, tone: 'ok' },
            {
              label: lt('Waiting for approval'),
              value: r.summary.awaiting,
              tone: r.summary.awaiting ? 'warn' : undefined,
            },
            {
              label: lt('Not assessed'),
              value: r.summary.notAssessed,
              tone: r.summary.notAssessed ? 'bad' : undefined,
            },
          ]),
          rowsTable(r.board, [
            { label: lt('Kind of data'), get: x => x.category },
            { label: lt('Why it is collected'), get: x => x.purpose },
            {
              label: lt('Basis'),
              get: x => (x.basis ? BASIS[x.basis] || x.basis : lt('Stated: {a}', { a: x.statedBasis })),
            },
            {
              label: lt('State'),
              get: x => chip(WORD[x.status] || x.status, TONE[x.status] || 'neutral', 'flag'),
            },
            { label: lt('Valid until'), get: x => (x.validUntil ? fmtDate(x.validUntil) : '—') },
            {
              label: '',
              get: x =>
                x.status === 'awaiting approval' && x.id
                  ? actionButton(
                      lt('Approve'),
                      async () => {
                        const ok = await confirmDialog({
                          title: lt('Approve this assessment?'),
                          text: lt('It becomes the recorded legal basis for “{a}” for a year.', {
                            a: x.category,
                          }),
                          confirmLabel: lt('Approve'),
                        });
                        if (!ok) return;
                        try {
                          await api.post(`/api/v1/b12/legal-basis/${x.id}/approve`, {});
                          toast(lt('Approved.'));
                          load();
                        } catch (e) {
                          toast(say(e), { tone: 'error' });
                        }
                      },
                      { small: true },
                    )
                  : '',
            },
          ]),
        );
        fill();
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    const form = h('div', { class: 'stack' });
    const fill = () => {
      const category = selectField(
        lt('Kind of data'),
        cats.map(c => ({ value: c.category, label: c.category })),
        { value: cats[0]?.category },
      );
      const basis = selectField(
        lt('Legal basis'),
        Object.entries(BASIS).map(([value, label]) => ({ value, label })),
        { value: 'public_interest' },
      );
      const why = textArea(lt('Why this basis fits'), { rows: 3, hint: lt('At least 20 characters.') });
      const need = textArea(
        lt('Why is this data necessary? (needed for the college’s legitimate interest)'),
        { rows: 2 },
      );
      const bal = textArea(
        lt('Why does this not override people’s rights? (needed for the college’s legitimate interest)'),
        { rows: 2 },
      );
      const kids = textArea(lt('How are children protected? (optional)'), { rows: 2 });
      clear(form).append(
        card(
          lt('Draft an assessment'),
          h(
            'div',
            { class: 'stack' },
            h('p', { class: 'muted' }, lt('You write the draft. A different administrator must approve it.')),
            category.el,
            basis.el,
            why.el,
            need.el,
            bal.el,
            kids.el,
            actionButton(
              lt('Save the draft'),
              async () => {
                clear(out);
                const body = { category: category.value(), basis: basis.value(), rationale: why.value() };
                if (need.value()) body.necessity = need.value();
                if (bal.value()) body.balance = bal.value();
                if (kids.value()) body.childSafeguards = kids.value();
                try {
                  await api.post('/api/v1/b12/legal-basis', body);
                  toast(lt('Draft saved. A different administrator can now approve it.'));
                  load();
                } catch (e) {
                  out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
                }
              },
              { kind: 'primary' },
            ),
            out,
          ),
        ),
      );
    };
    load();
    return { el: h('div', { class: 'stack' }, box, form), stop() {} };
  };

  const transfers = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const form = h('div', { class: 'stack' });
    const out = h('div', { 'aria-live': 'polite' });
    const load = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get('/api/v1/b12/transfers');
        clear(box).append(
          r.missing.length
            ? verdict('warn', lt('{a} host(s) receive data without an assessment.', { a: r.missing.length }))
            : verdict('ok', lt('Every host that receives data has an assessment.')),
          figures([
            { label: lt('Hosts'), value: r.summary.hosts },
            { label: lt('Approved'), value: r.summary.approved, tone: 'ok' },
            { label: lt('Missing'), value: r.summary.missing, tone: r.summary.missing ? 'bad' : undefined },
            { label: lt('Expired'), value: r.summary.expired },
          ]),
          rowsTable(r.board, [
            { label: lt('Host'), get: x => x.host },
            { label: lt('What it is for'), get: x => x.purpose },
            { label: lt('Country'), get: x => x.country },
            { label: lt('Safeguard'), get: x => (x.safeguard ? SAFE[x.safeguard] || x.safeguard : '—') },
            {
              label: lt('State'),
              get: x => chip(WORD[x.status] || x.status, TONE[x.status] || 'neutral', 'flag'),
            },
            {
              label: '',
              get: x =>
                x.status === 'awaiting approval' && x.id
                  ? actionButton(
                      lt('Approve'),
                      async () => {
                        try {
                          await api.post(`/api/v1/b12/transfers/${x.id}/approve`, {});
                          toast(lt('Approved.'));
                          load();
                        } catch (e) {
                          toast(say(e), { tone: 'error' });
                        }
                      },
                      { small: true },
                    )
                  : '',
            },
          ]),
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    const host = textField(lt('Host that receives the data'), { placeholder: 'portal.example.ac.ke' });
    const country = textField(lt('Country it is stored in'), { placeholder: 'Kenya' });
    const safe = selectField(
      lt('Safeguard'),
      Object.entries(SAFE).map(([value, label]) => ({ value, label })),
      { value: 'contract_clauses' },
    );
    const evidence = textArea(lt('Evidence the safeguard exists'), {
      rows: 2,
      hint: lt('For example, the contract reference. At least 10 characters.'),
    });
    const risk = textArea(lt('Risks and how they are handled'), {
      rows: 3,
      hint: lt('At least 10 characters.'),
    });
    form.append(
      card(
        lt('Draft a transfer assessment'),
        h(
          'div',
          { class: 'stack' },
          host.el,
          country.el,
          safe.el,
          evidence.el,
          risk.el,
          actionButton(
            lt('Save the draft'),
            async () => {
              clear(out);
              try {
                await api.post('/api/v1/b12/transfers', {
                  host: host.value(),
                  country: country.value(),
                  safeguard: safe.value(),
                  evidence: evidence.value(),
                  risk: risk.value(),
                });
                toast(lt('Draft saved. A different administrator can now approve it.'));
                load();
              } catch (e) {
                out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
    );
    load();
    return { el: h('div', { class: 'stack' }, box, form), stop() {} };
  };

  const g = group(
    [
      { id: 'legal', label: lt('Why we collect data'), build: legal },
      { id: 'transfers', label: lt('Where data goes'), build: transfers },
    ],
    { label: lt('Data protection'), prefix: 'dp' },
  );
  root.append(g.el);
  return g;
}
