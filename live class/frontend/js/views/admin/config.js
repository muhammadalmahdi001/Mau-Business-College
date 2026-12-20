// Platform settings an administrator may change. The 21-seat limit can only be lowered.
import { h, mount } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { textField, checkField, textArea, validate } from '../../ui/field.js';
import { actionButton } from '../../ui/button.js';
import { banner } from '../../ui/banner.js';
import { toast } from '../../ui/toast.js';
import { kvList } from '../../ui/table.js';

import { lt } from '../../learn/i18n.js';
const FLAGS = {
  whiteboard: 'Whiteboard',
  polls: 'Polls and quizzes',
  breakouts: 'Breakout rooms',
  screenshare: 'Screen sharing',
};

export default async function config({ root }) {
  const r = await api.get('/api/v1/admin/config');
  const c = r.config;
  const seats = textField(lt('Seats per class'), {
    type: 'number',
    value: c.maxParticipants,
    min: 1,
    max: r.hardLimit,
    hint: lt('At most {a}, including trainers.', { a: r.hardLimit }),
  });
  const upload = textField(lt('Largest upload (MB)'), {
    type: 'number',
    value: c.maxUploadMb,
    min: 1,
    max: 100,
  });
  const reminders = textField(lt('Reminders before class (minutes, comma separated)'), {
    value: c.reminderMin.join(', '),
  });
  const types = textArea(lt('Allowed file types'), {
    value: c.allowedTypes.join(', '),
    rows: 2,
    hint: lt('Comma separated, without dots.'),
  });
  const domains = textArea(lt('Approved library websites'), {
    value: c.libraryDomains.join('\n'),
    rows: 3,
    hint: lt('One per line.'),
  });
  const mfa = textField(lt('Roles that must use two-step sign-in'), {
    value: c.mfaRequiredRoles.join(', '),
    hint: lt('For example: admin, auditor, trainer'),
  });
  const rec = checkField(lt('Recording is allowed on this platform'), { checked: c.recordingEnabled });
  const flags = Object.fromEntries(
    Object.entries(FLAGS).map(([k, l]) => [k, checkField(l, { checked: c.flags[k] !== false })]),
  );

  const save = async () => {
    const list = s =>
      s
        .split(/[\n,]+/)
        .map(x => x.trim())
        .filter(Boolean);
    if (
      !validate([
        {
          field: seats,
          message: lt('Choose 1 to {a}.', { a: r.hardLimit }),
          check: v => v >= 1 && v <= r.hardLimit,
        },
        { field: upload, message: lt('Choose 1 to 100.'), check: v => v >= 1 && v <= 100 },
      ])
    )
      return;
    await api.put('/api/v1/admin/config', {
      maxParticipants: seats.value(),
      maxUploadMb: upload.value(),
      reminderMin: list(reminders.value())
        .map(Number)
        .filter(n => n > 0)
        .slice(0, 5),
      allowedTypes: list(types.value()),
      libraryDomains: list(domains.value()),
      mfaRequiredRoles: list(mfa.value()),
      recordingEnabled: rec.value(),
      flags: Object.fromEntries(Object.entries(flags).map(([k, f]) => [k, f.value()])),
    });
    toast(lt('Settings saved. They apply to new classes straight away.'), { tone: 'success' });
  };
  mount(
    root,
    banner('info', lt('Changes are written to the audit ledger'), null),
    card(lt('Rooms and files'), h('div', { class: 'form-grid' }, seats.el, upload.el, reminders.el, mfa.el)),
    card(lt('Allowed content'), h('div', {}, types.el, domains.el)),
    card(lt('Features'), h('div', {}, rec.el, ...Object.values(flags).map(f => f.el))),
    card(
      lt('This installation'),
      kvList([
        ['Environment', r.env],
        ['College portal', r.portalAdapter],
      ]),
    ),
    h('div', {}, actionButton('Save settings', save, { kind: 'primary', icon: 'check' })),
  );
}
