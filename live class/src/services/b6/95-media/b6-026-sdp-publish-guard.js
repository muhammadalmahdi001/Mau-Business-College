// B6-026: reads the media direction inside every offer or answer the server relays and refuses one that sends audio or video the sender is not allowed to publish, whatever the client flags say.
import { svc, get, tbl } from '../../../lib/b6.js';
export const sdpSends = sdp => {
  const out = { audio: false, video: false };
  for (const sec of String(sdp || '')
    .split(/\r?\nm=/)
    .slice(1)) {
    const kind = sec.split(' ')[0];
    if (kind !== 'audio' && kind !== 'video') continue;
    const dir = (/\r?\na=(sendrecv|sendonly|recvonly|inactive)/.exec('\n' + sec) || [])[1] || 'sendrecv';
    const port = Number(sec.split(' ')[1]);
    if (port !== 0 && (dir === 'sendrecv' || dir === 'sendonly')) out[kind] = true;
  }
  return out;
};
export default svc({
  id: 'sdp-publish-guard',
  code: 'B6-026',
  group: 'media6',
  order: 640,
  who: ['trainer', 'admin'],
  st: 'P',
  name: 'SDP publish guard: server decides who may send audio and video from the SDP itself',
  closes: {
    'LC-387': [
      'P',
      'Offers and answers that send media the sender may not publish are refused at signalling',
    ],
  },
  limit:
    'Enforced at signalling on the SDP the sender submits. In a peer-to-peer mesh the server cannot see media packets, so a hacked browser that bypasses signalling entirely is not stopped; only an SFU can enforce this fully.',
  summary:
    'For every “offer” and “answer” the SDP is parsed: an m=audio or m=video section with sendrecv or sendonly counts as publishing. If the person’s room role may not use the microphone or camera, the message is refused with 403 and the refusal is counted.',
  actions: [
    get(
      'Refusals',
      '/api/v1/b6/media/publish-refusals',
      tbl('rows', 'ts|When|time', 'who|Who', 'kind|Media', 'session|Class'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const L = () => ctx.db.t('b6_publish_refusals');
    ctx.hooks.around.push(async (r, rt, next) => {
      if (
        r.method === 'POST' &&
        rt.p === '/api/v1/sessions/:sid/signal' &&
        r.member &&
        ['offer', 'answer'].includes(r.body?.kind)
      ) {
        const s = sdpSends(r.body.data?.sdp);
        const rel = r.access.relation;
        const no = [];
        if (s.audio && !ctx.media.can(r.session.id, r.user.id, rel, 'mic')) no.push('audio');
        if (
          s.video &&
          !ctx.media.can(r.session.id, r.user.id, rel, 'cam') &&
          !ctx.media.can(r.session.id, r.user.id, rel, 'screen')
        )
          no.push('video');
        if (no.length) {
          L().insert({ ts: Date.now(), userId: r.user.id, sessionId: r.session.id, kind: no.join('+') });
          ctx.log.audit(r, 'b6.publish.refused', { kinds: no });
          throw new ctx.HttpError(403, 'publish_not_permitted', { kinds: no });
        }
      }
      return next();
    });
    ctx.route(
      'GET',
      '/api/v1/b6/media/publish-refusals',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => ({
        rows: L()
          .all()
          .filter(x => r.user.role === 'admin' || ctx.kit.isStaffRel(ctx.kit.relationOf(r.user, x.sessionId)))
          .slice(-100)
          .reverse()
          .map(x => ({ ts: x.ts, who: ctx.kit.userName(x.userId), kind: x.kind, session: x.sessionId })),
      }),
    );
  },
});
