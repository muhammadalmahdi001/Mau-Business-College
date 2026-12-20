// B11-039: screen-reader status updates: a catalogue of what each event says, in English and Swahili, and a queue that does not flood a reader (LC-412).
import { multi, sget } from '../../../lib/b11.js';
import { Announcer } from '../../../../frontend/js/shared/a11y.js';
export const CATALOG = {
  'session.live': { en: 'The class has started', sw: 'Darasa limeanza', level: 'assertive' },
  'session.paused': { en: 'The class is paused', sw: 'Darasa limesimamishwa', level: 'assertive' },
  'session.ended': { en: 'The class has ended', sw: 'Darasa limeisha', level: 'assertive' },
  'poll.opened': { en: 'A new poll is open', sw: 'Kura mpya imefunguliwa', level: 'polite' },
  'quiz.opened': { en: 'A quiz is open', sw: 'Jaribio limefunguliwa', level: 'polite' },
  'muted.by.trainer': { en: 'The trainer muted you', sw: 'Mkufunzi amekunyamazisha', level: 'assertive' },
  'hand.lowered': { en: 'Your hand was lowered', sw: 'Mkono wako umeshushwa', level: 'polite' },
  'share.started': { en: 'Screen sharing started', sw: 'Kushiriki skrini kumeanza', level: 'polite' },
  'share.stopped': { en: 'Screen sharing stopped', sw: 'Kushiriki skrini kumekoma', level: 'polite' },
  'recording.started': {
    en: 'This class is being recorded',
    sw: 'Darasa hili linarekodiwa',
    level: 'assertive',
  },
  'connection.lost': {
    en: 'Connection lost. Reconnecting',
    sw: 'Muunganisho umekatika. Inaunganisha tena',
    level: 'assertive',
  },
  'connection.back': { en: 'Connection restored', sw: 'Muunganisho umerudi', level: 'polite' },
  'chat.new': { en: 'New chat message', sw: 'Ujumbe mpya wa gumzo', level: 'polite' },
};
export const speak = (events, lang = 'en') => {
  const a = new Announcer();
  const out = [];
  for (const e of events) {
    const c = CATALOG[e.event];
    if (c) a.push(c[lang] || c.en, { level: c.level, key: e.key || e.event, now: e.at });
  }
  let t = events.length ? Math.min(...events.map(e => e.at)) : 0;
  for (let i = 0; i < 400 && a.pending; i++, t += 200) {
    const n = a.next(t);
    if (n) out.push({ at: t, text: n.text, level: n.level });
  }
  return out;
};
export default multi({
  id: 'live-announcer',
  code: 'B11-039',
  group: 'access11',
  order: 4139,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: with a screen reader running, trigger each event; it must be spoken once, urgent ones first, and a burst of chat messages must not flood the reader.',
  closes: {
    'LC-412': [
      'K',
      'Message catalogue (English, Swahili), urgency and the de-duplicating, rate-limited queue are built and tested; speech through aria-live needs a screen reader',
    ],
  },
  name: 'Screen-reader announcements: catalogue and a queue that does not flood',
  summary:
    'Every room event has a short message in English and Swahili and an urgency. Urgent messages go first, repeats within four seconds are dropped, and no more than four are spoken in ten seconds, so a chat burst cannot drown the reader.',
  actions: [
    sget(
      'Announcement catalogue',
      '/api/v1/b11/a11y/announcements',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'event', label: 'Event' },
          { key: 'en', label: 'English' },
          { key: 'sw', label: 'Swahili' },
          { key: 'level', label: 'Urgency' },
        ],
      },
      { auto: true, who: ['admin', 'trainer', 'student'] },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b11/a11y/announcements',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      () => ({ result: { rows: Object.entries(CATALOG).map(([event, v]) => ({ event, ...v })) } }),
    );
    ctx.route('POST', '/api/v1/b11/a11y/announcements/rehearse', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { events: 'arr:1..200', lang: 'enum:en|sw?' });
      return {
        result: {
          spoken: speak(
            b.events.map(e => ({ event: String(e.event), key: e.key, at: Number(e.at) || 0 })),
            b.lang || 'en',
          ),
        },
      };
    });
  },
});
