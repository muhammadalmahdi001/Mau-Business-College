// L3-002: classes above 21 learners (the college wants up to 70). The browser-to-browser mesh cannot carry more
// than 21, so a bigger class must say how it is carried:
//   interactive  the default: at most 21 (hard limit), mesh or media server
//   large        up to the large-class limit (70), media server only: learners listen and watch the trainer and
//                the person speaking; learner cameras are not published; a lost media server never falls back to
//                the mesh (that would melt phones and the server) and the trainer is alerted instead
//   broadcast    the trainer streams to YouTube (unlisted live); the room embeds the stream; learners take part by
//                chat, questions and polls; seats, attendance and the register work as before
// The seat limit is the only number that changes with the tier, and only here. The hard limit of 21 stays the
// ceiling for every class that is not large or broadcast.
import { l3Service, makeWindowLimiter } from '../../lib/l3.js';
import { sfuEnv } from '../../lib/b10-livekit.js';

export const TIERS = ['interactive', 'large', 'broadcast'];
export const DEFAULT_LARGE_MAX = 70;
export const ABSOLUTE_LARGE_MAX = 200; // an operator can raise LC_LARGE_MAX to at most this
export const STAFF = ['lead', 'co', 'admin'];

// A YouTube link or a bare video id becomes the 11-character id, or null.
export function parseStreamId(input) {
  const s = String(input ?? '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(?:live|embed|shorts)\/([\w-]{11})/.exec(u.pathname);
      if (m) id = m[1];
    }
  }
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}

export const embedUrl = id =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1&autoplay=1`;

// What a class may have as its seat ceiling, and why not when it may not.
export function ceilingFor({ tier, hardLimit, largeMax, sfuConfigured, youtubeMode, streamId }) {
  if (!tier || tier === 'interactive') return { ceiling: hardLimit, ok: true };
  if (tier === 'large') {
    if (!sfuConfigured) return { ceiling: hardLimit, ok: false, why: 'large_class_needs_media_server' };
    return { ceiling: largeMax, ok: true };
  }
  if (tier === 'broadcast') {
    if (!youtubeMode) return { ceiling: hardLimit, ok: false, why: 'broadcast_not_enabled' };
    if (!streamId) return { ceiling: hardLimit, ok: false, why: 'broadcast_needs_stream' };
    return { ceiling: largeMax, ok: true };
  }
  return { ceiling: hardLimit, ok: false, why: 'unknown_media_tier' };
}

// In a large class learners do not publish video (70 cameras to 70 phones is not possible). Staff keep theirs.
export function filterSources(sources, tier, relation) {
  if (tier !== 'large' || STAFF.includes(relation)) return sources;
  return sources.filter(s => s === 'microphone');
}

// Which transport a client must use right now.
export function transportFor({ tier, effective, streamId }) {
  if (tier === 'broadcast') return { transport: 'stream', canMesh: false, reason: 'the class is streamed' };
  if (tier === 'large') {
    return effective === 'sfu'
      ? { transport: 'sfu', canMesh: false, reason: 'large class: media server only' }
      : { transport: 'unavailable', canMesh: false, reason: 'media_server_down' };
  }
  return { transport: effective === 'sfu' ? 'sfu' : 'mesh', canMesh: true, reason: 'interactive class' };
}

export default l3Service({
  id: 'l3-large-class',
  code: 'L3-002',
  order: 7102,
  st: 'K',
  text: 'Large classes (up to 70) through the media server or a YouTube stream: seat ceiling by tier, no mesh fallback, no learner video, stream embed, watching count',
  limit:
    "THE RULES (CEILING, VALIDATION, NO MESH FALLBACK, GRANTS WITHOUT LEARNER VIDEO, STREAM ID PARSING, CSP) ARE TESTED HERE; NO MEDIA SERVER HAS CARRIED 70 PEOPLE AND NO YOUTUBE STREAM HAS BEEN EMBEDDED. Test large: run LiveKit, set LC_SFU_URL/KEY/SECRET, set the media mode to sfu, create a class with tier large and 60+ seats, join from 60 phones or a load tool and watch the server CPU and a learner phone's data use. Test broadcast: set LC_YOUTUBE_MODE=1, make an unlisted live in YouTube Studio, paste its link into the class, join as a learner. Operator cost: a media server for 70 listeners is a small VPS; a YouTube stream costs nothing but learners leave the college's servers and Google sees the viewing.",
  routes(ctx, T) {
    const largeMax = () =>
      Math.max(
        ctx.cfg.hardLimit,
        Math.min(
          ABSOLUTE_LARGE_MAX,
          +process.env.LC_LARGE_MAX || +ctx.sysconf?.largeClassMax || DEFAULT_LARGE_MAX,
        ),
      );
    const settings = () => ctx.db.t('kv').get('b9:media')?.v || {};
    const sfuConfigured = () => {
      const e = sfuEnv(settings());
      return settings().mode === 'sfu' && !!e.url && !!e.key && !!e.secret;
    };
    const youtubeMode = () => process.env.LC_YOUTUBE_MODE === '1';
    const tierOf = cls => (TIERS.includes(cls?.policy?.mediaTier) ? cls.policy.mediaTier : 'interactive');
    const effective = () => ctx.b10?.mediaEffective?.().effective || 'mesh';

    const rules = cls => ({
      tier: tierOf(cls),
      hardLimit: ctx.cfg.hardLimit,
      largeMax: largeMax(),
      sfuConfigured: sfuConfigured(),
      youtubeMode: youtubeMode(),
      streamId: cls?.policy?.streamId || '',
    });

    ctx.largeClass = {
      tiers: TIERS,
      largeMax,
      tierOf,
      ceiling: cls => ceilingFor(rules(cls)).ceiling,
      // The seat limit for a class that is not interactive; null means "use the normal rule".
      limitFor(cls) {
        if (tierOf(cls) === 'interactive') return null;
        const c = ceilingFor(rules(cls));
        return Math.max(1, Math.min(c.ceiling, cls.policy?.maxParticipants ?? c.ceiling));
      },
      // Called when a policy is saved: checks the tier, reads the stream link, and sets the seat number's ceiling.
      normalizePolicy(policy) {
        const out = { ...policy };
        if (!TIERS.includes(out.mediaTier)) out.mediaTier = 'interactive';
        out.streamId = out.mediaTier === 'broadcast' ? parseStreamId(out.streamId) || '' : '';
        const c = ceilingFor({ ...rules({ policy: out }), tier: out.mediaTier, streamId: out.streamId });
        if (!c.ok) throw new ctx.HttpError(400, c.why);
        out.maxParticipants = Math.max(1, Math.min(c.ceiling, Math.floor(out.maxParticipants)));
        return out;
      },
      filterSources: (sources, session, rel) => filterSources(sources, tierOf(ctx.kit.cls(session)), rel),
      transport: cls =>
        transportFor({ tier: tierOf(cls), effective: effective(), streamId: cls?.policy?.streamId }),
    };

    // The content-security policy must let the page talk to the media server and frame the stream, or neither
    // works in a browser. It follows the settings live, so changing the media server needs no restart.
    const baseCsp = ctx.secHeaders['content-security-policy'];
    Object.defineProperty(ctx.secHeaders, 'content-security-policy', {
      enumerable: true,
      configurable: true,
      get() {
        let csp = baseCsp;
        const url = sfuEnv(settings()).url;
        if (url) {
          try {
            const u = new URL(url.replace(/^wss?:/, m => (m === 'wss:' ? 'https:' : 'http:')));
            const ws = (u.protocol === 'https:' ? 'wss://' : 'ws://') + u.host;
            csp = csp.replace("connect-src 'self'", `connect-src 'self' ${u.origin} ${ws}`);
          } catch {
            /* a malformed address adds nothing */
          }
        }
        if (youtubeMode())
          csp = csp.replace(
            "frame-src 'self' blob:",
            "frame-src 'self' blob: https://www.youtube-nocookie.com",
          );
        return csp;
      },
      set() {},
    });

    ctx.route('GET', '/api/v1/l3/large-class/options', { need: 'any', roles: ['trainer', 'admin'] }, () => {
      const base = rules(null);
      const t = tier => ceilingFor({ ...base, tier, streamId: 'x'.repeat(11) });
      return {
        hardLimit: base.hardLimit,
        largeMax: base.largeMax,
        youtubeMode: base.youtubeMode,
        tiers: [
          { tier: 'interactive', available: true, ceiling: base.hardLimit },
          { tier: 'large', available: t('large').ok, ceiling: base.largeMax, why: t('large').why || null },
          {
            tier: 'broadcast',
            available: t('broadcast').ok,
            ceiling: base.largeMax,
            why: t('broadcast').why || null,
          },
        ],
      };
    });

    ctx.route('GET', '/api/v1/sessions/:sid/l3/media-plan', { need: 'access' }, r => {
      const tier = tierOf(r.cls);
      const plan = transportFor({ tier, effective: effective(), streamId: r.cls?.policy?.streamId });
      const id = r.cls?.policy?.streamId || '';
      return {
        tier,
        ...plan,
        limit: ctx.seats.limit(r.cls),
        occupied: ctx.seats.occupied(r.session.id),
        learnerVideo: tier !== 'large',
        stream: tier === 'broadcast' && id ? { id, embed: embedUrl(id) } : null,
      };
    });

    // Broadcast classes: learners report that the stream is playing, so the trainer can see how many are watching.
    const allow = makeWindowLimiter({ perWindow: 6, windowMs: 60000 });
    ctx.route('POST', '/api/v1/sessions/:sid/l3/stream/watching', { need: 'member' }, r => {
      if (tierOf(r.cls) !== 'broadcast') throw new ctx.HttpError(409, 'not_a_broadcast_class');
      if (!allow(r.user.id)) throw new ctx.HttpError(429, 'too_many_pings');
      const playing = r.body?.playing !== false;
      const row = T('watching').find(x => x.sessionId === r.session.id && x.userId === r.user.id);
      const next = { sessionId: r.session.id, userId: r.user.id, playing, at: Date.now() };
      if (row) T('watching').update(row.id, next);
      else T('watching').insert(next);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l3/stream/watching', { need: 'staff' }, r => {
      const fresh = T('watching').where(x => x.sessionId === r.session.id && Date.now() - x.at < 90000);
      return {
        watching: fresh.filter(x => x.playing).length,
        paused: fresh.filter(x => !x.playing).length,
        seated: ctx.seats.occupied(r.session.id),
      };
    });

    // A large class that loses the media server is not rescued by the mesh: staff are told.
    ctx.kit.every?.(
      'l3-large-class-watch',
      20000,
      () => {
        let raised = 0;
        for (const s of ctx.kit.sessionsWhere(
          (x, c) => ['live', 'paused'].includes(x.status) && tierOf(c) === 'large',
        )) {
          if (effective() === 'sfu') continue;
          ctx.kit.alert({
            kind: 'media.large_class_degraded',
            key: 'large-' + s.id,
            severity: 'high',
            sessionId: s.id,
            text: 'The media server is unreachable. This large class cannot fall back to direct connections; learners cannot hear the class until it returns.',
            ttlMs: 900000,
          });
          raised++;
        }
        return { raised };
      },
      { title: 'Large class media watch' },
    );
  },
});
