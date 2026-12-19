// B11-063: personal-data breach notification package: the regulator's form fields, the notice to affected people and the timeline, ready to send (LC-404).
import { multi, sget, act } from '../../../lib/b11.js';
export function buildPackage(
  inc,
  { org = 'MAU Business College', dpo = '', contact = '', now = Date.now() } = {},
) {
  const disc = inc.discoveredAt || inc.ts || now;
  const due = disc + 72 * 3600000;
  const left = Math.round((due - now) / 3600000);
  const fields = {
    'Name of the data controller': org,
    'Contact of the data protection officer': dpo || '(set LC_DPO_CONTACT)',
    'Date and time the breach was discovered': new Date(disc).toISOString(),
    'Description of the breach': inc.text,
    'Number of people affected (approximate)': inc.affected ?? 'unknown',
    'Categories of data affected': inc.categories || 'to be completed',
    'Likely consequences': inc.consequences || 'to be completed',
    'Measures taken or proposed': inc.measures || 'to be completed',
    'Date the regulator was notified': inc.notifiedAt ? new Date(inc.notifiedAt).toISOString() : null,
  };
  const missing = Object.entries(fields)
    .filter(([, v]) => v === 'to be completed' || v === null || String(v).startsWith('(set'))
    .map(([k]) => k);
  const notice = `Dear student,\n\nWe are writing to tell you about a security incident that may affect your personal data at ${org}. ${inc.text}\n\nWhat we are doing: ${inc.measures || 'we are investigating and will update you'}.\nWhat you can do: be careful with unexpected messages and change your password if you reuse it elsewhere.\nContact: ${contact || dpo || 'the college data protection officer'}.\n`;
  return {
    incidentId: inc.id,
    deadline: new Date(due).toISOString(),
    hoursLeft: left,
    overdue: left < 0,
    ready: missing.length === 0,
    missing,
    regulatorForm: fields,
    subjectNotice: notice,
    timeline: [
      { at: new Date(disc).toISOString(), what: 'Discovered' },
      ...(inc.notifiedAt ? [{ at: new Date(inc.notifiedAt).toISOString(), what: 'Regulator notified' }] : []),
      { at: new Date(due).toISOString(), what: 'Deadline (72 hours)' },
    ],
  };
}
export default multi({
  id: 'breach-package',
  code: 'B11-063',
  group: 'secure11',
  order: 4163,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS THE REAL MAILBOX AND PEOPLE: set LC_REGULATOR_EMAIL and LC_DPO_CONTACT, record a test incident, press “Send to regulator mailbox” and confirm the message arrives; the legal decision to notify and the content remain the data protection officer’s.',
  closes: {
    'LC-404': [
      'K',
      'Breach package is built from the incident record (regulator form fields, notice to affected people, timeline, missing-field list) and can be sent to the configured regulator mailbox; the send needs a real mail provider and the decision to notify is human',
    ],
  },
  name: 'Breach notification package: regulator form, subject notice and timeline',
  summary:
    'From a recorded personal-data incident builds the 72-hour notification: every field the regulator’s form asks for (with the ones still missing listed), a plain-language notice to affected people, and a timeline with the hours left. One action sends the package to the configured mailbox and records that it was sent.',
  actions: [
    sget(
      'Package for an incident',
      '/api/v1/b11/privacy/breach-package/:iid',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
    act(
      'send',
      'Send to regulator mailbox',
      'POST',
      '/api/v1/b11/privacy/breach-package/:iid/send',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Send the notification package now?' },
    ),
  ],
  routes(ctx) {
    const find = id => {
      const i = ctx.db.t('incidents').get(id);
      if (!i || i.kind !== 'privacy_breach') throw new ctx.HttpError(404, 'incident_not_found');
      return i;
    };
    const org = () => ctx.sysconf.orgName || 'MAU Business College';
    ctx.route('GET', '/api/v1/b11/privacy/breach-package/:iid', { need: 'admin' }, r => ({
      result: buildPackage(find(r.params.iid), {
        org: org(),
        dpo: process.env.LC_DPO_CONTACT || '',
        contact: process.env.LC_DPO_CONTACT || '',
      }),
    }));
    ctx.route('POST', '/api/v1/b11/privacy/breach-package/:iid/send', { need: 'admin' }, async r => {
      const to = process.env.LC_REGULATOR_EMAIL;
      if (!to) throw new ctx.HttpError(400, 'no_regulator_email');
      const i = find(r.params.iid);
      const pkg = buildPackage(i, {
        org: org(),
        dpo: process.env.LC_DPO_CONTACT || '',
        contact: process.env.LC_DPO_CONTACT || '',
      });
      if (!pkg.ready) throw new ctx.HttpError(409, 'package_incomplete', { missing: pkg.missing });
      const text = Object.entries(pkg.regulatorForm)
        .map(([k, v]) => k + ': ' + v)
        .join('\n');
      ctx.jobs.enqueue('email', {
        to,
        subject: 'Personal data breach notification: ' + org(),
        preview: text,
        from: process.env.LC_SMTP_FROM || 'no-reply@measur.ac.ke',
      });
      ctx.db.t('incidents').update(i.id, { notifiedAt: Date.now(), notifiedVia: 'package' });
      ctx.log.audit(r, 'privacy.breach_notified', { incidentId: i.id });
      return { result: { queued: true, to } };
    });
  },
});
