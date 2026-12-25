import { t } from '../core/i18n.js';
// Sign-in screen: portal ID and password, authenticator code when needed, college single sign-on when configured.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { brandLogo, COLLEGE_NAME } from '../core/brand.js';
import { api } from '../core/api.js';
import { textField, validate } from '../ui/field.js';
import { button, actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';

import { lt } from '../learn/i18n.js';
export function renderLogin(root, { onSignedIn, notice }) {
  const id = textField(t('login.id'), {
    value: '',
    autocomplete: 'username',
    required: true,
  });
  const pw = textField(t('login.password'), {
    type: 'password',
    autocomplete: 'current-password',
    required: true,
  });
  const code = textField(lt('Authenticator code'), {
    inputmode: 'numeric',
    autocomplete: 'one-time-code',
    hint: lt('The 6 digits from your authenticator app.'),
    maxlength: 6,
  });
  const codeBox = h('div', { hidden: true }, code.el);
  const msg = h('div');
  const sso = h('div', { hidden: true });
  const sso2 = h('div', { hidden: true });
  let oidcEnabled = false;

  api
    .get('/api/v1/auth/oidc/config', { quiet401: true })
    .then(c => {
      if (c?.enabled) {
        oidcEnabled = true;
        sso2.hidden = true;
        sso.hidden = false;
        sso.append(
          h('hr'),
          h(
            'a',
            { class: 'btn btn-secondary btn-block', href: c.startUrl || '/api/v1/auth/oidc/start' },
            icon('key'),
            h('span', {}, lt('Sign in with your college account')),
          ),
        );
      }
    })
    .catch(() => {});

  api
    .get('/api/v1/auth/sso/config', { quiet401: true })
    .then(c => {
      if (c?.enabled && !oidcEnabled) {
        sso2.hidden = false;
        sso2.append(
          h(
            'a',
            { class: 'btn btn-secondary btn-block', href: '/api/v1/auth/sso/start' },
            icon('key'),
            h('span', {}, lt('Sign in with SSO')),
          ),
        );
      }
    })
    .catch(() => {});

  async function submit() {
    msg.replaceChildren();
    if (
      !validate([
        { field: id, message: lt('Enter your portal ID.') },
        { field: pw, message: lt('Enter your password.') },
      ])
    )
      return;
    try {
      const r = await api.post(
        '/api/v1/auth/login',
        { externalId: id.value(), password: pw.value(), code: code.value() || undefined },
        { quiet401: true },
      );
      api.setToken(r.token);
      onSignedIn(r.user, r);
    } catch (e) {
      if (e.message === 'mfa_code_required') {
        codeBox.hidden = false;
        code.input.focus();
        msg.replaceChildren(
          banner('info', lt('One more step'), lt('Enter the code from your authenticator app.')),
        );
        return;
      }
      msg.replaceChildren(banner('problem', lt('We could not sign you in'), e.plain));
    }
  }

  const form = h(
    'form',
    {
      novalidate: true,
      onsubmit: e => {
        e.preventDefault();
        submit();
      },
    },
    msg,
    id.el,
    pw.el,
    codeBox,
    actionButton(t('login.submit'), submit, { kind: 'primary', block: true, type: 'button' }),
    sso,
    sso2,
  );
  form.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      submit();
    }
  });

  root.replaceChildren(
    h(
      'div',
      { class: 'auth' },
      h(
        'section',
        { class: 'auth-art' },
        h(
          'div',
          {},
          h('div', { class: 'auth-logo' }, brandLogo({ className: 'auth-logo-img', small: false })),
          h('p', { class: 'auth-kicker' }, COLLEGE_NAME),
          h('div', { class: 'tape' }),
        ),
        h(
          'div',
          { class: 'stack' },
          h('h1', {}, t('login.hero')),
          h(
            'p',
            {},
            lt('Join your class, show your work and see exactly where your attendance and evidence stand.'),
          ),
          h(
            'ul',
            { class: 'auth-points' },
            [
              'Every item says where it stands: present, waiting for review, missing.',
              'Built for every learner: big buttons, camera first, works on a weak connection.',
              'Feedback is written as direction, never as a verdict.',
            ].map(t => h('li', {}, icon('check-circle'), t)),
          ),
        ),
        h('p', { class: 'small' }, lt('MAU Business College · Live classes')),
      ),
      h(
        'section',
        { class: 'auth-form' },
        h(
          'div',
          { class: 'card' },
          h('h2', { style: { marginBottom: '4px' } }, t('login.title')),
          h('p', { class: 'muted' }, t('login.lede')),
          notice ? banner('waiting', null, notice) : null,
          form,
        ),
      ),
    ),
  );
  id.input.focus();
}
