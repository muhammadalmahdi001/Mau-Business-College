// B3-040: personal iCalendar (RFC 5545) feed of the user's classes for Google/Outlook/Apple calendars; revocable HMAC token; cancelled classes appear as CANCELLED.
import crypto from 'node:crypto';
export default {
  id: 'ics-feed',
  order: 128.5,
  group: 'scheduling',
  codes: {
    'B3-040': [
      'B',
      'Calendar feed (.ics, RFC 5545) with revocable per-user token, reminders, cancellations and sequence numbers',
    ],
  },
  ui: {
    scope: 'global',
    who: ['any'],
    title: 'Calendar feed',
    summary:
      'Subscribe once and your phone calendar follows reschedules and cancellations. The link contains a secret token: anyone with the link can read your class times, so rotate it if shared.',
    actions: [
      {
        id: 'url',
        label: 'Show my feed link',
        method: 'GET',
        path: '/api/v1/b3/ics/me',
        fields: [],
        render: { type: 'kv', keys: ['url', 'note'] },
      },
      {
        id: 'rot',
        label: 'Rotate (revoke old link)',
        method: 'POST',
        path: '/api/v1/b3/ics/rotate',
        fields: [],
        confirm: 'The old link stops working. Continue?',
        render: { type: 'kv', keys: ['url'] },
      },
      {
        id: 'dl',
        label: 'Download .ics once',
        method: 'GET',
        path: '/api/v1/b3/ics/me/download',
        fields: [],
        render: { type: 'download', file: 'measur-classes.ics' },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_ics');
    const sec = ctx.cfg.secrets.linkSecret;
    const mac = s =>
      crypto
        .createHmac('sha256', sec)
        .update('ics:' + s)
        .digest('base64url')
        .slice(0, 22);
    const token = u => {
      const row = T().find(x => x.userId === u.id) || T().insert({ userId: u.id, ver: 1 });
      const b = `${u.id}.${row.ver}`;
      return Buffer.from(b).toString('base64url') + '.' + mac(b);
    };
    const resolve = tok => {
      const [a, m] = String(tok)
        .replace(/\.ics$/, '')
        .split('.');
      if (!a || !m) return null;
      let b;
      try {
        b = Buffer.from(a, 'base64url').toString();
      } catch {
        return null;
      }
      const x = Buffer.from(mac(b)),
        y = Buffer.from(m);
      if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) return null;
      const [uid, ver] = b.split('.');
      const row = T().find(z => z.userId === uid);
      return row && String(row.ver) === ver ? ctx.kit.user(uid) : null;
    };
    const esc = s =>
      String(s).replace(/\\/g, '\\\\').replace(/;/g, ';').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = l => {
      const b = Buffer.from(l);
      if (b.length <= 75) return l;
      const out = [];
      let i = 0,
        first = true;
      while (i < b.length) {
        let n = first ? 75 : 74;
        while (i + n < b.length && (b[i + n] & 0xc0) === 0x80) n--;
        out.push((first ? '' : ' ') + b.subarray(i, i + n).toString());
        i += n;
        first = false;
      }
      return out.join('\r\n');
    };
    const stamp = ms =>
      new Date(ms)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}/, '');
    const build = user => {
      const L = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//MAU Business College//Live Class//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:MAU Business College classes',
        'X-WR-TIMEZONE:Africa/Nairobi',
      ];
      const now = stamp(Date.now());
      for (const s of ctx.views
        .forUser(user)
        .filter(x => x.plannedEnd > Date.now() - 30 * 86400000 && x.status !== 'archived')) {
        const seq = ctx.db.t('schedule_history').count(h => h.sessionId === s.id);
        L.push(
          'BEGIN:VEVENT',
          `UID:${s.id}@measur-live`,
          `DTSTAMP:${now}`,
          `DTSTART:${stamp(s.plannedStart)}`,
          `DTEND:${stamp(s.plannedEnd)}`,
          `SEQUENCE:${seq}`,
          `SUMMARY:${esc(s.title)}`,
          `DESCRIPTION:${esc(`Cohort ${s.cohortId}. Join from the MAU Business College portal when the class opens.`)}`,
          `STATUS:${s.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
        );
        if (s.status !== 'cancelled')
          L.push(
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            `DESCRIPTION:${esc(s.title)} starts soon`,
            'TRIGGER:-PT10M',
            'END:VALARM',
          );
        L.push('END:VEVENT');
      }
      L.push('END:VCALENDAR');
      return L.map(fold).join('\r\n') + '\r\n';
    };
    const base = r => (ctx.cfg.publicUrl || `http://${r.headers.host || 'localhost'}`) + '/api/v1/b3/ics/';
    ctx.route('GET', '/api/v1/b3/ics/me', { need: 'any' }, r => ({
      url: base(r) + token(r.user) + '.ics',
      note: 'Treat this link like a password.',
    }));
    ctx.route('POST', '/api/v1/b3/ics/rotate', { need: 'any' }, r => {
      const row = T().find(x => x.userId === r.user.id) || T().insert({ userId: r.user.id, ver: 0 });
      T().update(row.id, { ver: row.ver + 1 });
      ctx.log.audit(r, 'ics.token_rotated', {});
      return { url: base(r) + token(r.user) + '.ics' };
    });
    ctx.route('GET', '/api/v1/b3/ics/me/download', { need: 'any' }, r => ({
      __raw: {
        body: build(r.user),
        headers: {
          'content-type': 'text/calendar; charset=utf-8',
          'content-disposition': 'attachment; filename="measur-classes.ics"',
        },
      },
    }));
    ctx.route('GET', '/api/v1/b3/ics/:token', { public: true }, r => {
      const u = resolve(r.params.token);
      if (!u || !u.active) throw new ctx.HttpError(404, 'not_found');
      return {
        __raw: {
          body: build(u),
          headers: {
            'content-type': 'text/calendar; charset=utf-8',
            'cache-control': 'private, max-age=300',
          },
        },
      };
    });
    ctx.b3.icsBuild = build;
  },
};
