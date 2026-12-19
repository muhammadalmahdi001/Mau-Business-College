// Join by invitation: an observer or guest pastes the code a trainer gave them.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { textField, validate } from '../ui/field.js';
import { actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { navigate } from '../core/router.js';

import { lt } from '../learn/i18n.js';
function sessionOf(token) {
  try {
    return JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).s;
  } catch {
    return null;
  }
}

export default async function join({ root, query }) {
  const code = textField(lt('Invitation code'), {
    value: query.code || '',
    required: true,
    hint: lt('The long code from your trainer. It works once.'),
  });
  const msg = h('div');
  const go = async () => {
    msg.replaceChildren();
    if (!validate([{ field: code, message: lt('Paste the invitation code.'), check: v => v.length >= 10 }]))
      return;
    const sid = sessionOf(code.value());
    if (!sid) {
      code.error(lt('That does not look like an invitation code. Copy it again.'));
      return;
    }
    try {
      const r = await api.post(`/api/v1/sessions/${sid}/invites/redeem`, { token: code.value() });
      navigate('/class/' + sid);
    } catch (e) {
      msg.replaceChildren(banner('problem', lt('This invitation did not work'), e.plain));
    }
  };
  root.append(
    pageHead({
      title: lt('Join with an invitation'),
      lede: lt('Observers and guests use the code a trainer sent them.'),
    }),
    card(
      null,
      h(
        'div',
        { class: 'stack', style: { maxWidth: '520px' } },
        msg,
        code.el,
        actionButton('Use this invitation', go, { kind: 'primary', icon: 'key' }),
      ),
    ),
  );
}
