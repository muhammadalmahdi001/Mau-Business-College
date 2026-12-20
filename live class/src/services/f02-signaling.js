export default {
  id: 'signaling-relay',
  order: 31,
  codes: {
    'LC-537': ['B', 'Signaling, authorization and membership state under application control'],
    'LC-538': ['B', 'Media transport (WebRTC) separate from institutional authorization'],
    'LC-089': [
      'P',
      'Live audio via WebRTC mesh between browsers',
      'Mesh scales poorly; no SFU yet; not load-tested at 21',
    ],
    'LC-090': ['P', 'Live video via WebRTC mesh between browsers', 'Same as LC-089'],
    'LC-562': [
      'P',
      'Media provider adapter boundary: all media goes through /signal + /ice-config',
      'Only mesh provider implemented',
    ],
    'LC-128': ['P', 'Media quality limits via /media/profile', 'Not tied to infrastructure capacity'],
  },
  init(ctx) {
    const kinds = sdp => {
      const out = new Set();
      for (const sec of String(sdp || '')
        .split(/\nm=/)
        .slice(1)) {
        const t = sec.split(' ')[0];
        if (/a=(sendonly|sendrecv)/.test(sec) || !/a=(recvonly|inactive)/.test(sec)) out.add(t);
      }
      return out;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/ice-config', { need: 'member' }, () => ({
      iceServers: (process.env.LC_STUN || 'stun:stun.l.google.com:19302').split(',').map(urls => ({ urls })),
      note: 'Configure TURN via LC_TURN_URL/LC_TURN_USER/LC_TURN_PASS for restrictive networks',
      ...(process.env.LC_TURN_URL
        ? {
            turn: {
              urls: process.env.LC_TURN_URL,
              username: process.env.LC_TURN_USER,
              credential: process.env.LC_TURN_PASS,
            },
          }
        : {}),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/signal', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        to: 'str:1..64',
        kind: 'enum:offer|answer|ice|bye|qos|meta',
        data: 'obj',
      });
      if (r.member.state !== 'active') throw new ctx.HttpError(403, 'member_not_active');
      const target = ctx.seats.activeMember(r.session.id, b.to);
      if (!target || (target.state === 'suspended' && false))
        throw new ctx.HttpError(404, 'peer_not_in_session');
      if (ctx.breakout && !ctx.breakout.sameRoom(r.session.id, r.user.id, b.to))
        throw new ctx.HttpError(403, 'peer_in_different_room');
      if (b.kind === 'offer' || b.kind === 'answer') {
        const k = kinds(b.data.sdp);
        const rel = r.access.relation;
        if (k.has('audio') && !ctx.media.can(r.session.id, r.user.id, rel, 'mic') && !b.data.recvOnlyAudio) {
          /* audio sent only if sdp sends it */
        }
        if (
          k.has('video') &&
          !ctx.media.can(r.session.id, r.user.id, rel, 'cam') &&
          !ctx.media.can(r.session.id, r.user.id, rel, 'screen') &&
          b.data.publishVideo
        )
          throw new ctx.HttpError(403, 'video_publish_not_permitted');
        if (b.data.publishAudio && !ctx.media.can(r.session.id, r.user.id, rel, 'mic'))
          throw new ctx.HttpError(403, 'audio_publish_not_permitted');
      }
      ctx.rt.publish(r.session.id, 'signal', { from: r.user.id, kind: b.kind, data: b.data }, { to: [b.to] });
      return { ok: true };
    });
  },
};
