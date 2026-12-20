// L3-001: making captions. Until now the room could only show captions that arrived. This service is the other end:
// a trainer or captioner (staff of the class) takes the captioner seat, then sends lines either typed by a person
// or recognised from speech by the browser. Lines are stored with class-relative times (so the existing VTT
// compiler turns them into a replay caption track), pushed to everyone in the room, and can be corrected afterwards.
// One captioner holds the seat at a time; a seat that stops sending for 60 seconds is free to take.
import { l3Service, makeWindowLimiter } from '../../lib/l3.js';

export const SEAT_TIMEOUT_MS = 60000;
export const MAX_LINE = 300;
export const MAX_BATCH = 20;
export const SOURCES = ['typist', 'speech'];
export const PHRASE_LIMITS = { count: 30, length: 120 };

export const cleanLine = text =>
  String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LINE);

export const seatIsFree = (row, now = Date.now()) =>
  !row || !row.active || now - row.lastSeenAt > SEAT_TIMEOUT_MS;

export default l3Service({
  id: 'l3-caption-console',
  code: 'L3-001',
  order: 7101,
  st: 'K',
  text: 'Caption console: captioner seat, typed or browser-recognised lines (batched, idempotent), corrections, personal phrase bank',
  limit:
    'THE SERVER SIDE (SEAT, LINES, CORRECTIONS, RATE LIMIT, VTT HAND-OFF) IS TESTED HERE; THE BROWSER SPEECH RECOGNISER (webkitSpeechRecognition) HAS NEVER LISTENED TO A REAL VOICE. Test: open a live class as the trainer in Chrome on HTTPS, Captions tab, choose Speak, say a sentence in English and one in Kiswahili, and read the line a learner sees. Chrome sends the audio to Google; a human typist is more accurate, especially for Kiswahili and code-switching.',
  routes(ctx, T) {
    const allow = makeWindowLimiter({ perWindow: 40, windowMs: 10000 });
    const seatOf = sid => T('caption_seat').find(x => x.sessionId === sid);
    const LINES = () => ctx.db.t('b3_caption_lines');
    const view = (row, now = Date.now()) => ({
      active: !seatIsFree(row, now),
      source: row?.source || null,
      lang: row?.lang || null,
      by: row && !seatIsFree(row, now) ? ctx.kit.userName(row.userId) : null,
      since: row?.since || null,
      lastLineAt: row?.lastLineAt || null,
      lines: row?.lines || 0,
    });
    const publishStatus = (sid, row) => ctx.rt.publish(sid, 'caption.status', view(row));

    ctx.route('POST', '/api/v1/sessions/:sid/l3/captions/start', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { source: 'enum:typist|speech', lang: 'enum:en|sw', takeover: 'bool?' });
      if (!['live', 'paused'].includes(r.session.status)) throw new ctx.HttpError(409, 'class_not_live');
      const now = Date.now();
      const cur = seatOf(r.session.id);
      if (!seatIsFree(cur, now) && cur.userId !== r.user.id && !b.takeover)
        throw new ctx.HttpError(409, 'captioner_active', { by: ctx.kit.userName(cur.userId) });
      const next = {
        sessionId: r.session.id,
        userId: r.user.id,
        source: b.source,
        lang: b.lang,
        active: true,
        since: cur && cur.userId === r.user.id && !seatIsFree(cur, now) ? cur.since : now,
        lastSeenAt: now,
        lastLineAt: cur?.lastLineAt || null,
        lines: cur?.lines || 0,
      };
      const row = cur ? T('caption_seat').update(cur.id, next) : T('caption_seat').insert(next);
      ctx.kit.audit(
        'captions.seat_taken',
        { source: b.source, lang: b.lang, takeover: !!b.takeover },
        {
          sessionId: r.session.id,
          actorId: r.user.id,
          actorRole: r.access.relation,
        },
      );
      publishStatus(r.session.id, row);
      return view(row);
    });

    ctx.route('POST', '/api/v1/sessions/:sid/l3/captions/stop', { need: 'staff' }, r => {
      const cur = seatOf(r.session.id);
      if (!cur || !cur.active) return view(cur);
      if (cur.userId !== r.user.id && r.access.relation !== 'lead' && r.access.relation !== 'admin')
        throw new ctx.HttpError(403, 'not_your_seat');
      const row = T('caption_seat').update(cur.id, { active: false });
      publishStatus(r.session.id, row);
      return view(row);
    });

    ctx.route('POST', '/api/v1/sessions/:sid/l3/captions/ping', { need: 'staff' }, r => {
      const cur = seatOf(r.session.id);
      if (!cur || cur.userId !== r.user.id || !cur.active) throw new ctx.HttpError(409, 'no_seat');
      return view(T('caption_seat').update(cur.id, { lastSeenAt: Date.now() }));
    });

    // Lines come in a batch so a phone that was offline for a moment can send what it kept. A line carries a
    // client sequence number; sending the same batch twice stores each line once.
    ctx.route('POST', '/api/v1/sessions/:sid/l3/captions/lines', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { lines: 'arr:1..' + MAX_BATCH });
      const cur = seatOf(r.session.id);
      if (!cur || cur.userId !== r.user.id || seatIsFree(cur)) throw new ctx.HttpError(409, 'no_seat');
      if (!['live', 'paused'].includes(r.session.status)) throw new ctx.HttpError(409, 'class_not_live');
      if (!allow(r.user.id, b.lines.length)) throw new ctx.HttpError(429, 'too_many_caption_lines');
      const t0 = r.session.actualStart || Date.now();
      const seen = new Set(
        LINES()
          .where(x => x.sessionId === r.session.id && x.by === r.user.id && x.seq != null)
          .map(x => x.seq),
      );
      const saved = [];
      let dup = 0;
      for (const item of b.lines) {
        const text = cleanLine(item?.text);
        if (!text) continue;
        const seq = Number.isInteger(item.seq) ? item.seq : null;
        if (seq !== null && seen.has(seq)) {
          dup++;
          continue;
        }
        const at =
          Number.isFinite(+item.at) && Math.abs(Date.now() - +item.at) < 120000 ? +item.at : Date.now();
        const row = LINES().insert({
          sessionId: r.session.id,
          text,
          lang: cur.lang,
          ts: at,
          tRel: Math.max(0, Math.round((at - t0) / 100) / 10),
          by: r.user.id,
          seq,
          source: cur.source,
        });
        if (seq !== null) seen.add(seq);
        ctx.rt.publish(r.session.id, 'caption.line', {
          id: row.id,
          text,
          lang: row.lang,
          tRel: row.tRel,
          source: cur.source,
        });
        saved.push({ id: row.id, seq, tRel: row.tRel });
      }
      T('caption_seat').update(cur.id, {
        lastSeenAt: Date.now(),
        lastLineAt: saved.length ? Date.now() : cur.lastLineAt,
        lines: (cur.lines || 0) + saved.length,
      });
      return { saved, duplicates: dup };
    });

    // A correction replaces the text everywhere (live history and the later replay track); the first version is kept.
    ctx.route('POST', '/api/v1/sessions/:sid/l3/captions/fix', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { id: 'str:1..64', text: 'str:1..' + MAX_LINE });
      const row = LINES().get(b.id);
      if (!row || row.sessionId !== r.session.id) throw new ctx.HttpError(404, 'caption_line_not_found');
      const text = cleanLine(b.text);
      if (!text) throw new ctx.HttpError(400, 'empty_line');
      LINES().update(row.id, {
        text,
        original: row.original ?? row.text,
        editedBy: r.user.id,
        editedAt: Date.now(),
      });
      ctx.rt.publish(r.session.id, 'caption.fix', { id: row.id, text });
      ctx.kit.audit(
        'captions.line_corrected',
        {},
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation, targetId: row.id },
      );
      return { id: row.id, text };
    });

    ctx.route('GET', '/api/v1/sessions/:sid/l3/captions/status', { need: 'access' }, r =>
      view(seatOf(r.session.id)),
    );

    ctx.route('GET', '/api/v1/sessions/:sid/l3/captions/mine', { need: 'staff' }, r => ({
      lines: LINES()
        .where(x => x.sessionId === r.session.id && x.by === r.user.id)
        .sort((a, c) => c.ts - a.ts)
        .slice(0, 25)
        .map(({ id, text, tRel, lang, source, original }) => ({
          id,
          text,
          tRel,
          lang,
          source,
          edited: original != null,
        })),
    }));

    ctx.route('GET', '/api/v1/l3/captions/phrases', { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      phrases: T('caption_phrases').find(x => x.userId === r.user.id)?.phrases || [],
      limits: PHRASE_LIMITS,
    }));

    ctx.route('PUT', '/api/v1/l3/captions/phrases', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const raw = r.body?.phrases;
      if (!Array.isArray(raw) || raw.length > PHRASE_LIMITS.count)
        throw new ctx.HttpError(400, 'invalid_phrases', PHRASE_LIMITS);
      const phrases = [...new Set(raw.map(p => cleanLine(p).slice(0, PHRASE_LIMITS.length)).filter(Boolean))];
      const row = T('caption_phrases').find(x => x.userId === r.user.id);
      if (row) T('caption_phrases').update(row.id, { phrases });
      else T('caption_phrases').insert({ userId: r.user.id, phrases });
      return { phrases };
    });

    // A seat that stops sending is released, so learners are not told a captioner is there when nobody is.
    ctx.kit.every?.(
      'l3-caption-seat-watch',
      15000,
      () => {
        let freed = 0;
        for (const row of T('caption_seat').where(x => x.active && seatIsFree(x))) {
          const next = T('caption_seat').update(row.id, { active: false });
          publishStatus(row.sessionId, next);
          freed++;
        }
        return { freed };
      },
      { title: 'Caption seat watch' },
    );
  },
});
