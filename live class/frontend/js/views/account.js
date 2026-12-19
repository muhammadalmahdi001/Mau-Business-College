// Profile and privacy: display preferences, two-step sign-in, data held about you, and requests about your data.
import { h, mount, copyText } from '../core/dom.js';
import { api } from '../core/api.js';
import { prefs } from '../core/state.js';
import { LANGUAGES, currentLang, t } from '../core/i18n.js';
import { roleLabel } from '../core/session.js';
import { fmtDateTime } from '../core/format.js';
import { pageHead, card, avatar } from '../ui/misc.js';
import { kvList, dataTable } from '../ui/table.js';
import { segmented, selectField, textField, textArea, validate } from '../ui/field.js';
import { button, actionButton } from '../ui/button.js';
import { statusChip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import { toast } from '../ui/toast.js';
import { loading } from '../ui/empty.js';

import { lt } from '../learn/i18n.js';
export default async function account({ root, me }) {
  const mfaBox = h('div'),
    reqBox = h('div', {}, loading()),
    catBox = h('div');

  const theme = segmented(
    [
      { value: 'auto', label: lt('Match my device') },
      { value: 'light', label: lt('Light') },
      { value: 'dark', label: lt('Dark') },
    ],
    { value: prefs.get().theme, label: lt('Theme'), onchange: v => prefs.set({ theme: v }) },
  );
  const text = segmented(
    [
      { value: 'normal', label: lt('Normal') },
      { value: 'large', label: lt('Larger') },
    ],
    { value: prefs.get().text, label: lt('Text size'), onchange: v => prefs.set({ text: v }) },
  );
  const layout = segmented(
    [
      { value: 'gallery', label: lt('Gallery') },
      { value: 'speaker', label: lt('Speaker') },
      { value: 'tiles', label: lt('Tiles') },
    ],
    { value: prefs.get().roomLayout, label: lt('Class layout'), onchange: v => prefs.set({ roomLayout: v }) },
  );

  const lang = segmented(LANGUAGES, {
    value: currentLang(),
    label: lt('Language'),
    onchange: v => prefs.set({ lang: v }),
  });
  const display = card(
    lt('How things look'),
    h(
      'div',
      { class: 'stack' },
      h('div', { class: 'field' }, h('div', { class: 'label' }, lt('Theme')), theme.el),
      h('div', { class: 'field' }, h('div', { class: 'label' }, lt('Text size')), text.el),
      h(
        'div',
        { class: 'field' },
        h('div', { class: 'label' }, t('lang.label')),
        lang.el,
        h('div', { class: 'hint' }, lt('The page changes when you leave and open it again.')),
      ),
      h(
        'div',
        { class: 'field' },
        h('div', { class: 'label' }, lt('Layout when you join a class')),
        layout.el,
        h('div', { class: 'hint' }, lt('You can change it inside the class too.')),
      ),
    ),
  );

  // ----- two-step sign-in
  const secret = h('div');
  const code = textField(lt('Code from the app'), {
    inputmode: 'numeric',
    maxlength: 6,
    hint: lt('Six digits'),
  });
  function mfa() {
    mount(
      mfaBox,
      card(
        lt('Two-step sign-in'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            {},
            lt(
              'Adds a six-digit code from an authenticator app when you sign in. Trainers and administrators should turn this on.',
            ),
          ),
          h(
            'div',
            { class: 'row' },
            actionButton(
              'Set up two-step sign-in',
              async () => {
                const r = await api.post('/api/v1/auth/mfa/enroll');
                mount(
                  secret,
                  banner('info', lt('Add this key to your authenticator app'), null),
                  h(
                    'div',
                    { class: 'code-line' },
                    h('code', {}, r.secret),
                    button(lt('Copy key'), {
                      small: true,
                      onclick: async () =>
                        toast((await copyText(r.secret)) ? lt('Copied.') : lt('Select the key and copy it.')),
                    }),
                  ),
                  r.otpauth || r.uri
                    ? h(
                        'p',
                        { class: 'small muted' },
                        lt('On a phone you can also open: '),
                        h('a', { href: r.otpauth || r.uri }, lt('the setup link')),
                      )
                    : null,
                );
              },
              { kind: 'primary', icon: 'shield' },
            ),
          ),
          secret,
          h(
            'div',
            { class: 'row', style: { alignItems: 'flex-end' } },
            code.el,
            actionButton(
              'Confirm the code',
              async () => {
                if (
                  !validate([
                    { field: code, message: lt('Enter the six digits.'), check: v => /^\d{6}$/.test(v) },
                  ])
                )
                  return;
                await api.post('/api/v1/auth/mfa/confirm', { code: code.value() });
                toast(lt('Two-step sign-in is on.'), { tone: 'success' });
                code.set('');
              },
              { icon: 'check' },
            ),
          ),
        ),
      ),
    );
  }
  mfa();

  // ----- data requests
  const kind = selectField(
    lt('What do you need?'),
    [
      { value: 'access', label: lt('A copy of the data you hold about me') },
      { value: 'rectification', label: lt('Correct something that is wrong') },
      { value: 'erasure', label: lt('Delete my data') },
      { value: 'restriction', label: lt('Stop using my data for now') },
    ],
    { value: 'access' },
  );
  const details = textArea(lt('Details'), {
    rows: 3,
    hint: lt('Optional. Tell us what you want us to know.'),
  });
  async function loadReqs() {
    const r = await api.get('/api/v1/privacy/requests');
    mount(
      reqBox,
      r.requests.length
        ? dataTable({
            caption: lt('Your requests'),
            rows: r.requests,
            columns: [
              {
                key: 'kind',
                label: lt('Request'),
                render: x =>
                  ({
                    access: 'Copy of my data',
                    rectification: 'Correction',
                    erasure: 'Deletion',
                    restriction: 'Restriction',
                  })[x.kind] || x.kind,
              },
              {
                key: 'status',
                label: lt('Status'),
                render: x =>
                  statusChip(
                    x.status === 'open' || x.status === 'pending' ? 'pending' : x.status,
                    x.status === 'open' ? 'Received' : undefined,
                  ),
              },
              { key: 'dueAt', label: lt('We answer by'), render: x => fmtDateTime(x.dueAt) },
              { key: 'note', label: lt('Reply'), render: x => x.note || '—' },
            ],
          }).el
        : h('p', { class: 'muted' }, lt('You have not sent a request.')),
    );
  }
  const requests = card(
    lt('Your data'),
    h(
      'div',
      { class: 'stack' },
      h(
        'p',
        {},
        lt(
          'You can ask what we hold, ask for a correction, or ask us to delete or pause use of your data. An administrator answers within the time shown.',
        ),
      ),
      kind.el,
      details.el,
      h(
        'div',
        {},
        actionButton(
          'Send request',
          async () => {
            await api.post('/api/v1/privacy/requests', {
              kind: kind.value(),
              details: details.value() || undefined,
            });
            details.set('');
            toast(lt('Request sent.'), { tone: 'success' });
            loadReqs();
          },
          { kind: 'primary', icon: 'send' },
        ),
      ),
      h('h3', {}, lt('Your requests')),
      reqBox,
    ),
  );

  api
    .get('/api/v1/compliance/data-categories')
    .then(r =>
      mount(
        catBox,
        card(
          lt('What we keep and why'),
          h(
            'dl',
            { class: 'kv' },
            r.categories.flatMap(c => [h('dt', {}, c.category), h('dd', {}, c.purpose)]),
          ),
        ),
      ),
    )
    .catch(() => {});

  root.append(
    pageHead({ title: lt('Profile and privacy') }),
    card(
      null,
      h(
        'div',
        { class: 'row' },
        avatar(me.name),
        h(
          'div',
          {},
          h('div', { class: 'display', style: { fontSize: '1.4rem' } }, me.name),
          h(
            'div',
            { class: 'muted' },
            lt('{a} · Portal ID {b}', { a: roleLabel(me.role), b: me.externalId }),
          ),
        ),
      ),
    ),
    h('div', { style: { height: '16px' } }),
    display,
    h('div', { style: { height: '16px' } }),
    mfaBox,
    h('div', { style: { height: '16px' } }),
    requests,
    h('div', { style: { height: '16px' } }),
    catBox,
  );
  await loadReqs().catch(() =>
    mount(reqBox, h('p', { class: 'muted' }, lt('Requests could not be loaded.'))),
  );
}
