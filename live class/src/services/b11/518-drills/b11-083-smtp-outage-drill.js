// B11-083: a real mail-server outage: the real SMTP client talks to a TCP port that refuses connections, then to a working server that appears later (LC-580).
import net from 'node:net';
import { drillSvc } from '../../../lib/b11.js';
export const subj = m => {
  const x = /^Subject: (.*)$/m.exec(m || '');
  if (!x) return null;
  const e = /^=\?UTF-8\?B\?(.+)\?=$/.exec(x[1].trim());
  return e ? Buffer.from(e[1], 'base64').toString('utf8') : x[1].trim();
};
export function fakeSmtp() {
  const got = [];
  const server = net.createServer(s => {
    let data = '',
      inData = false,
      msg = '';
    s.write('220 drill ESMTP\r\n');
    s.on('data', d => {
      const text = d.toString('latin1');
      if (inData) {
        msg += text;
        if (/\r\n\.\r\n$/.test(msg)) {
          inData = false;
          got.push(msg);
          msg = '';
          s.write('250 queued\r\n');
        }
        return;
      }
      data += text;
      let i;
      while ((i = data.indexOf('\r\n')) >= 0) {
        const line = data.slice(0, i);
        data = data.slice(i + 2);
        const u = line.toUpperCase();
        if (u.startsWith('EHLO') || u.startsWith('HELO')) s.write('250-drill\r\n250 8BITMIME\r\n');
        else if (u.startsWith('MAIL') || u.startsWith('RCPT') || u === 'RSET' || u === 'NOOP')
          s.write('250 ok\r\n');
        else if (u === 'DATA') {
          inData = true;
          msg = '';
          s.write('354 go\r\n');
        } else if (u === 'QUIT') {
          s.write('221 bye\r\n');
          s.end();
        } else s.write('250 ok\r\n');
      }
    });
  });
  return { server, got };
}
export default drillSvc({
  id: 'smtp-outage-drill',
  code: 'B11-083',
  group: 'drill11',
  order: 4183,
  path: '/api/v1/b11/drill/smtp-outage',
  st: 'B',
  limit:
    'The outage is a closed port on this machine, not a provider’s failure; a provider’s greylisting and rate limits are not reproduced.',
  closes: {
    'LC-580': [
      'B',
      'A real SMTP outage is exercised with the real client: connection refused leaves the job queued with a retry and the notice in the portal; when a working server appears the same job delivers exactly once',
    ],
  },
  name: 'Real SMTP outage drill',
  summary:
    'Points the real e-mail sender at a port where nothing listens and queues a drill notice. The in-portal notice must exist at once, the e-mail job must stay queued with a later retry and the connection error. Then a working SMTP server is started on that port, the job is retried, and exactly one message must arrive.',
  async run(ctx, r, chk) {
    const u = ctx.identity.ensure('ST015');
    const J = ctx.db.t('jobs');
    const made = [];
    const keep = {
      h: process.env.LC_SMTP_HOST,
      p: process.env.LC_SMTP_PORT,
      u: process.env.LC_SMTP_USER,
      s: process.env.LC_SMTP_SECURE,
      st: process.env.LC_SMTP_STARTTLS,
    };
    const free = await new Promise(res => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => res(p));
      });
    });
    process.env.LC_SMTP_HOST = '127.0.0.1';
    process.env.LC_SMTP_PORT = String(free);
    delete process.env.LC_SMTP_USER;
    delete process.env.LC_SMTP_SECURE;
    delete process.env.LC_SMTP_STARTTLS;
    const smtp = fakeSmtp();
    try {
      const n = ctx.db.t('notifications').insert({
        userId: u.id,
        type: 'drill.notice',
        title: 'DRILL notice',
        body: 'drill',
        read: false,
        dedupeKey: 'b11-083-' + Date.now(),
        createdAt: Date.now(),
      });
      made.push(['notifications', n.id]);
      const to = u.email || 'drill@example.org';
      const job = ctx.jobs.enqueue('email', {
        to,
        subject: 'DRILL mail',
        preview: 'drill body',
        notificationId: n.id,
      });
      made.push(['jobs', job.id]);
      chk(
        'the notice exists in the portal at once',
        'present',
        ctx.db.t('notifications').get(n.id) ? 'present' : 'missing',
        !!ctx.db.t('notifications').get(n.id),
      );
      await ctx.jobsTick();
      let j = J.get(job.id);
      chk(
        'with the server down the job stays queued, attempt 1',
        'queued / 1',
        `${j.status} / ${j.attempts}`,
        j.status === 'queued' && j.attempts === 1,
      );
      chk(
        'the connection error is kept',
        'refused',
        /ECONNREFUSED|refused|connect/i.test(j.error || '') ? 'refused' : j.error || 'none',
        /ECONNREFUSED|refused|connect/i.test(j.error || ''),
      );
      chk(
        'the retry is scheduled later',
        '> now',
        Math.round((j.runAt - Date.now()) / 1000) + ' s ahead',
        j.runAt > Date.now(),
      );
      await new Promise(res => smtp.server.listen(free, '127.0.0.1', res));
      J.update(job.id, { runAt: Date.now() - 1 });
      await ctx.jobsTick();
      j = J.get(job.id);
      chk('the job completes when the server is back', 'done', j.status, j.status === 'done');
      chk('exactly one message arrived', 1, smtp.got.length, smtp.got.length === 1);
      chk(
        'the message carries the subject',
        'DRILL mail',
        subj(smtp.got[0]) === 'DRILL mail' ? 'DRILL mail' : subj(smtp.got[0]) || 'missing',
        subj(smtp.got[0]) === 'DRILL mail',
      );
    } finally {
      try {
        smtp.server.close();
      } catch {}
      for (const [k, v] of [
        ['LC_SMTP_HOST', keep.h],
        ['LC_SMTP_PORT', keep.p],
        ['LC_SMTP_USER', keep.u],
        ['LC_SMTP_SECURE', keep.s],
        ['LC_SMTP_STARTTLS', keep.st],
      ]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      for (const [t, id] of made) ctx.db.t(t).remove(id);
    }
  },
});
