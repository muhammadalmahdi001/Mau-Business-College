// L3-006: the weekly review by e-mail, for learners who ask for it (off by default). On Sunday evening, Nairobi time,
// each opted-in learner gets the same figures as the review screen: classes, minutes, quiz average, notes counted
// (never what the notes say). The e-mail goes through the normal e-mail queue, so held-back and unsubscribed
// addresses are respected. A learner who turned on the weekly push gets "your review is ready" at the same time.
import { l3Service } from '../../lib/l3.js';
import { buildWeek, weekBounds } from '../l2/l2-011-weekly-review.js';

const WORDS = {
  en: {
    subject: n => `Your week at MAU Business College: ${n.attended} of ${n.scheduled} classes attended`,
    hi: name => `Hello ${name},`,
    lead: 'Here is your week in review.',
    classes: (a, s, m) => `Classes: you attended ${a} of ${s}, about ${m} minutes in class.`,
    quizzes: (t, avg) =>
      t
        ? `Quizzes: ${t} submitted${avg === null ? '' : `, average ${avg}%`}.`
        : 'Quizzes: none submitted this week.',
    notes: (e, w) =>
      e ? `Notes: you worked on ${e} note${e === 1 ? '' : 's'} (${w} words).` : 'Notes: none this week.',
    missed: 'Classes to catch up on:',
    foot: 'You get this e-mail because you turned it on. You can turn it off any time under Preferences in the portal.',
  },
  sw: {
    subject: n => `Wiki yako MAU Business College: umehudhuria madarasa ${n.attended} kati ya ${n.scheduled}`,
    hi: name => `Habari ${name},`,
    lead: 'Hii ni mapitio ya wiki yako.',
    classes: (a, s, m) => `Madarasa: ulihudhuria ${a} kati ya ${s}, takriban dakika ${m} darasani.`,
    quizzes: (t, avg) =>
      t
        ? `Maswali: ${t} yamewasilishwa${avg === null ? '' : `, wastani ${avg}%`}.`
        : 'Maswali: hakuna yaliyowasilishwa wiki hii.',
    notes: (e, w) =>
      e ? `Maelezo: ulifanya kazi kwenye maelezo ${e} (maneno ${w}).` : 'Maelezo: hakuna wiki hii.',
    missed: 'Madarasa ya kufidia:',
    foot: 'Unapata barua pepe hii kwa sababu uliiwasha. Unaweza kuizima wakati wowote kwenye Mapendeleo ndani ya tovuti.',
  },
};

const dayFmt = (ts, lang) =>
  new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ts));

// Pure: a week (from buildWeek) becomes a subject and a plain-text body.
export function renderReviewEmail(week, { name = '', lang = 'en' } = {}) {
  const w = WORDS[lang] || WORDS.en;
  const c = week.classes;
  const missed = c.list.filter(
    x => x.status === 'ended' && !['present', 'late', 'left_early'].includes(x.mine || ''),
  );
  const lines = [
    w.hi(name || ''),
    '',
    w.lead,
    '',
    w.classes(c.attended, c.scheduled, c.minutes),
    w.quizzes(week.quizzes.taken, week.quizzes.average),
    w.notes(week.notes.edited, week.notes.words),
  ];
  if (missed.length) lines.push('', w.missed, ...missed.map(x => `- ${x.title} (${dayFmt(x.at, lang)})`));
  lines.push('', w.foot);
  return { subject: w.subject({ attended: c.attended, scheduled: c.scheduled }), text: lines.join('\n') };
}

// Sunday from 18:00 in the college's zone; the week to review is the one that is ending.
export function inSendWindow(now, zone = 'Africa/Nairobi') {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(now))
      .map(x => [x.type, x.value]),
  );
  return p.weekday === 'Sun' && +p.hour >= 18
    ? { ok: true, weekStart: weekBounds(now, zone).start }
    : { ok: false };
}

export default l3Service({
  id: 'l3-weekly-review-email',
  code: 'L3-006',
  order: 7106,
  st: 'K',
  text: 'Weekly review e-mail (opt-in, Sunday evening Nairobi, English or Kiswahili, counts only) and the "review is ready" push',
  limit:
    'THE SCHEDULE, THE TEXT, THE OPT-IN AND THE ONE-PER-WEEK RULE ARE TESTED HERE; NO MAIL SERVER HAS DELIVERED ONE. Test: set the SMTP settings, turn the e-mail on for a test learner, run POST /api/v1/l3/week-review/send with force, and read it in a real inbox (also check spam). Without SMTP settings the message is written to data/outbox/email.jsonl.',
  routes(ctx, T) {
    const l2 = n => ctx.db.t('l2_' + n);
    const rowOf = uid => T('week_email').find(x => x.userId === uid);
    const langOf = uid => (l2('prefs').find(p => p.userId === uid)?.prefs?.lang === 'sw' ? 'sw' : 'en');
    const optedIn = uid => !!rowOf(uid)?.on;

    ctx.route('GET', '/api/v1/learner/week-email', { need: 'any', roles: ['student'] }, r => ({
      on: optedIn(r.user.id),
      hasAddress: !!r.user.email || String(r.user.externalId).includes('@'),
      when: 'Sunday evening',
    }));
    ctx.route('PUT', '/api/v1/learner/week-email', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.body, { on: 'bool' });
      const row = rowOf(r.user.id);
      if (row) T('week_email').update(row.id, { on: b.on });
      else T('week_email').insert({ userId: r.user.id, on: b.on });
      return { on: b.on };
    });
    ctx.route('GET', '/api/v1/learner/week-email/preview', { need: 'any', roles: ['student'] }, r =>
      renderReviewEmail(buildWeek(ctx, l2, r.user), { name: r.user.name, lang: langOf(r.user.id) }),
    );

    // One pass: anyone who asked, once per week. `force` ignores the clock for a test or a catch-up.
    const run = (now = Date.now(), force = false) => {
      const win = force ? { ok: true, weekStart: weekBounds(now).start } : inSendWindow(now);
      const out = { emailed: 0, pushed: 0, skipped: 0 };
      if (!win.ok) return out;
      for (const u of ctx.db.t('users').where(x => x.role === 'student' && x.active !== false)) {
        const wantsEmail = optedIn(u.id);
        const wantsPush =
          ctx.l3Push?.prefsOf(u.id).weekly && ctx.db.t('b7_push_subs').count(s => s.userId === u.id) > 0;
        if (!wantsEmail && !wantsPush) continue;
        const key = `${win.weekStart}:${u.id}`;
        const done = T('week_sent').find(x => x.key === key) || { key, email: false, push: false, id: null };
        const week = buildWeek(ctx, l2, u, now);
        if (wantsEmail && !done.email) {
          const to = u.email || (String(u.externalId).includes('@') ? u.externalId : null);
          const optedOutOfMail = ctx.db.t('notif_prefs').find?.(p => p.userId === u.id)?.email === false;
          if (!to || optedOutOfMail) out.skipped++;
          else {
            const m = renderReviewEmail(week, { name: u.name, lang: langOf(u.id) });
            ctx.jobs.enqueue('email', { to, subject: m.subject, preview: m.text });
            done.email = true;
            out.emailed++;
          }
        }
        if (wantsPush && !done.push) {
          ctx.b7
            ?.pushTo?.(u.id, {
              title: 'Your week in review is ready',
              body: `${week.classes.attended} of ${week.classes.scheduled} classes attended.`,
              type: 'weekly.review',
            })
            ?.catch?.(() => {});
          done.push = true;
          out.pushed++;
        }
        if (done.id) T('week_sent').update(done.id, { email: done.email, push: done.push });
        else T('week_sent').insert({ key, email: done.email, push: done.push, at: now });
      }
      return out;
    };
    ctx.l3Weekly = { run };
    ctx.route('POST', '/api/v1/l3/week-review/send', { need: 'admin' }, r =>
      run(Date.now(), !!r.body?.force),
    );
    ctx.kit.every?.('l3-weekly-review-email', 15 * 60000, () => run(), {
      title: 'Weekly review e-mail and push',
    });
  },
});
