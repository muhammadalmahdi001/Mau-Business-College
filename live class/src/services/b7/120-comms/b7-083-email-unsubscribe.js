// B7-083: every e-mail carries a signed one-click link that turns off non-mandatory e-mail for that person without signing in.
import { svc, get, kv, hmacHex, safeEq, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'email-unsubscribe',
  code: 'B7-083',
  group: 'comms7',
  order: 944,
  who: ['admin'],
  name: 'E-mail one-click unsubscribe: signed link in every e-mail that turns off optional e-mail without a login',
  limit:
    'The link is appended to e-mail bodies only when LC_PUBLIC_URL is set; with it unset the endpoint and tokens work but e-mails do not yet contain the link.',
  summary:
    'A token is “user id . signature” (HMAC, no expiry) so it works in old messages. GET shows a confirmation sentence; POST (including mail-client one-click, RFC 8058) sets e-mail to off in the person’s notification preferences. Mandatory notices (class cancelled and similar) still go out as before. Each use is ledgered without the e-mail address.',
  actions: [get('Unsubscribe counters', '/api/v1/b7/comms/unsubscribe/stats', kv(), { auto: true })],
  init(ctx) {
    const sig = uid => hmacHex(ctx.cfg.secrets.tokenSecret + ':unsub', uid).slice(0, 32);
    const url = uid =>
      (process.env.LC_PUBLIC_URL || '').replace(/\/$/, '') +
      '/api/v1/b7/unsubscribe?t=' +
      uid +
      '.' +
      sig(uid);
    ctx.b7 = ctx.b7 || {};
    ctx.b7.unsubscribeUrl = url;
    const U = b7t(ctx)('unsubs');
    if (ctx.jobs?.enqueue) {
      const orig = ctx.jobs.enqueue.bind(ctx.jobs);
      ctx.jobs.enqueue = (name, p, o) => {
        if (
          name === 'email' &&
          process.env.LC_PUBLIC_URL &&
          p?.to &&
          p.preview &&
          !String(p.preview).includes('/b7/unsubscribe')
        ) {
          const u = ctx.db.t('users').find(x => x.externalId === p.to);
          if (u)
            p = {
              ...p,
              preview: p.preview + '\n\nStop optional e-mails: ' + url(u.id),
              unsubscribeUrl: url(u.id),
            };
        }
        return orig(name, p, o);
      };
    }
    const apply = t => {
      const [uid, s] = String(t || '').split('.');
      if (!uid || !s || !safeEq(s, sig(uid))) throw new ctx.HttpError(400, 'invalid_token');
      const u = ctx.db.t('users').get(uid);
      if (!u) throw new ctx.HttpError(404, 'user_not_found');
      const P = ctx.db.t('notif_prefs');
      const cur = P.find(p => p.userId === uid);
      cur ? P.update(cur.id, { email: false }) : P.insert({ userId: uid, email: false });
      U.insert({ at: Date.now(), userId: uid });
      ctx.audit.append({ type: 'b7.email.unsubscribed', actorId: uid, actorRole: 'self', payload: {} });
      return u;
    };
    ctx.route('GET', '/api/v1/b7/unsubscribe', { public: true }, r => ({
      message:
        'To stop optional e-mails, send a POST to this address (your mail app does this with one tap), or press the button on the page.',
      hint: 'POST /api/v1/b7/unsubscribe?t=<token>',
    }));
    ctx.route('POST', '/api/v1/b7/unsubscribe', { public: true }, r => {
      apply(r.query.t);
      return { unsubscribed: true, note: 'Mandatory notices such as class cancellations are still sent.' };
    });
    ctx.route('GET', '/api/v1/b7/comms/unsubscribe/stats', { need: 'admin' }, () => ({
      total: U.all().length,
      last7Days: U.count(x => Date.now() - x.at < 7 * 86400000),
      linkInEmails: !!process.env.LC_PUBLIC_URL,
    }));
  },
});
