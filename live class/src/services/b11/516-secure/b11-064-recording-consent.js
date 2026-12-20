// B11-064: recording consent mode: when the legal basis for recording is consent, a student chooses yes or no; “no” means joining with camera and microphone off; the choice can be withdrawn later (LC-398).
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
export const decide = ({ mode, body, existing }) => {
  if (mode !== 'consent') return { needed: false };
  const d = body?.recordingConsent;
  if (d === 'yes' || d === 'no') return { needed: false, decision: d };
  if (existing) return { needed: false, decision: existing.decision };
  return { needed: true };
};
export default multi({
  id: 'recording-consent',
  code: 'B11-064',
  group: 'secure11',
  order: 4164,
  who: ['admin', 'student'],
  st: 'B',
  limit:
    'Which basis applies is the data protection officer’s decision; this service enforces whichever is set.',
  closes: {
    'LC-398': [
      'B',
      'A consent mode exists next to acknowledgement: the student is asked yes or no, “no” joins with camera and microphone off, withdrawal is possible at any time and every choice is recorded; whether consent or acknowledgement is the right basis is a legal decision',
    ],
  },
  name: 'Recording consent mode: yes, no, withdraw',
  summary:
    'The administrator sets the mode for recorded classes: acknowledge (default) or consent. In consent mode joining asks for an explicit yes or no; a student who says no can still attend with camera and microphone off, and can change their mind at any time. Every decision is stored with the notice version.',
  actions: [
    sget(
      'Consent mode',
      '/api/v1/b11/privacy/consent-mode',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'set',
      'Set consent mode',
      'PUT',
      '/api/v1/b11/privacy/consent-mode',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'mode', label: 'Mode (acknowledge or consent)' }] },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:consent-mode';
    const mode = () => kvGet(ctx, KEY, { mode: 'acknowledge' }).mode;
    const T = () => ctx.db.t('b11_recording_consent');
    const cur = (sid, uid) => T().find(x => x.sid === sid && x.userId === uid);
    const apply = (sid, uid, d) => {
      const m = ctx.media.state(sid);
      m.consentOff ??= {};
      if (d === 'no') {
        m.perms[uid] = { mic: false, cam: false, screen: false };
        m.consentOff[uid] = true;
      } else if (m.consentOff[uid]) {
        delete m.perms[uid];
        delete m.consentOff[uid];
      }
      ctx.save();
      ctx.rt.publish(sid, 'media.permissions', { userId: uid, consent: d }, { staffOnly: true });
    };
    ctx.joinChecks.push(r => {
      if (r.user.role !== 'student' || r.cls.policy.recording === 'off') return;
      const ex = cur(r.session.id, r.user.id);
      const d = decide({ mode: mode(), body: r.body, existing: ex });
      if (d.needed)
        throw new ctx.HttpError(428, 'recording_consent_required', {
          question:
            'May this class record you (camera, microphone, chat)? If not, you can still attend with camera and microphone off.',
          choices: ['yes', 'no'],
        });
      if (d.decision) {
        if (!ex || ex.decision !== d.decision) {
          if (ex) T().update(ex.id, { decision: d.decision, ts: Date.now() });
          else
            T().insert({
              sid: r.session.id,
              userId: r.user.id,
              decision: d.decision,
              noticeVersion: '2026.1',
              ts: Date.now(),
            });
        }
        if (d.decision === 'no') apply(r.session.id, r.user.id, 'no');
      }
    });
    ctx.route('GET', '/api/v1/b11/privacy/consent-mode', { need: 'admin' }, () => ({
      result: { mode: mode() },
    }));
    ctx.route('PUT', '/api/v1/b11/privacy/consent-mode', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { mode: 'enum:acknowledge|consent' });
      kvSet(ctx, KEY, { mode: b.mode });
      ctx.log.audit(r, 'privacy.consent_mode', { mode: b.mode });
      return { result: { mode: b.mode } };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b11/recording-consent', { need: 'access' }, r => {
      const b = ctx.validate(r.body, { decision: 'enum:yes|no' });
      const ex = cur(r.session.id, r.user.id);
      if (ex) T().update(ex.id, { decision: b.decision, ts: Date.now(), changed: true });
      else
        T().insert({
          sid: r.session.id,
          userId: r.user.id,
          decision: b.decision,
          noticeVersion: '2026.1',
          ts: Date.now(),
        });
      apply(r.session.id, r.user.id, b.decision);
      ctx.log.audit(r, 'privacy.recording_consent', { decision: b.decision });
      return {
        result: {
          decision: b.decision,
          note:
            b.decision === 'no'
              ? 'Your camera and microphone are off. You can change this at any time.'
              : 'Thank you.',
        },
      };
    });
  },
});
