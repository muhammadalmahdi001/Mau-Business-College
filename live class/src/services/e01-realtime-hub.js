import { uid } from '../core/util.js';
export default {
  id: 'realtime-hub',
  order: 12,
  codes: {
    'LC-545': ['P', 'Real-time signaling over Server-Sent Events + POST', 'SSE not WebSocket; one-way push'],
    'LC-385': [
      'P',
      'Event stream requires bearer token (header) and membership',
      'No WebSocket-specific hardening',
    ],
    'LC-386': [
      'P',
      'Origin validated on stream connect',
      'Allow-list must be set for cross-origin deployment',
    ],
    'LC-552': ['B', 'Graceful shutdown closes streams and flushes data'],
    'LC-389': ['B', 'Secure session termination: ended session closes all streams'],
  },
  init(ctx) {
    const clients = new Map();
    const guards = [];
    ctx.rt = { guards, clients };
    const list = sid => clients.get(sid) || new Set();
    ctx.rt.publish = (sid, type, data = {}, o = {}) => {
      const msg = `event: ${type}\ndata: ${JSON.stringify({ ...data, _ts: Date.now() })}\n\n`;
      for (const c of list(sid)) {
        if (o.to && !o.to.includes(c.userId)) continue;
        if (o.staffOnly && !['lead', 'co', 'admin'].includes(c.relation)) continue;
        if (o.filter && !o.filter(c)) continue;
        c.res.write(msg);
      }
    };
    ctx.rt.connections = (sid, uid_) => [...list(sid)].filter(c => !uid_ || c.userId === uid_);
    ctx.rt.kickConn = (c, why = 'kicked') => {
      try {
        c.res.write(`event: kicked\ndata: ${JSON.stringify({ reason: why })}\n\n`);
        c.res.end();
      } catch {}
    };
    ctx.rt.kickUser = (userId, sid) => {
      for (const [s, set] of clients)
        if (!sid || s === sid) for (const c of [...set]) if (c.userId === userId) ctx.rt.kickConn(c);
    };
    ctx.rt.closeSession = sid => {
      for (const c of [...list(sid)]) ctx.rt.kickConn(c, 'session_ended');
    };
    ctx.rt.closeAll = () => {
      for (const set of clients.values())
        for (const c of set) {
          try {
            c.res.end();
          } catch {}
        }
    };
    ctx.route('GET', '/api/v1/sessions/:sid/events', { need: 'access', stream: true }, async r => {
      const origin = r.headers.origin;
      if (origin && new URL(origin).host !== r.headers.host && !ctx.cfg.allowedOrigins.includes(origin))
        throw new ctx.HttpError(403, 'origin_not_allowed');
      const m = ctx.seats.memberAny(r.session.id, r.user.id);
      const staff = ['lead', 'co', 'admin'].includes(r.access.relation);
      if (!(m && ['active', 'disconnected', 'suspended', 'waiting'].includes(m.state)) && !staff)
        throw new ctx.HttpError(403, 'join_first');
      const c = {
        res: r.res,
        userId: r.user.id,
        relation: r.access.relation,
        connId: uid('cn'),
        deviceId: (r.query.device || 'dev').slice(0, 64),
        sid: r.session.id,
        since: Date.now(),
      };
      for (const g of guards) await g(c, r);
      r.res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        ...ctx.secHeaders,
      });
      r.res.write(`event: hello\ndata: ${JSON.stringify({ connId: c.connId, userId: c.userId })}\n\n`);
      if (!clients.has(c.sid)) clients.set(c.sid, new Set());
      clients.get(c.sid).add(c);
      const hb = setInterval(() => r.res.write(': hb\n\n'), 15000);
      r.req.on('close', () => {
        clearInterval(hb);
        clients.get(c.sid)?.delete(c);
        ctx.bus.emit('rt.close', c);
      });
      ctx.bus.emit('rt.connect', c);
    });
    ctx.bus.on('session.state', ({ session, to }) => {
      if (['ended', 'cancelled', 'archived'].includes(to)) {
        ctx.rt.publish(session.id, 'session.ended', { status: to });
        setTimeout(() => ctx.rt.closeSession(session.id), 300).unref();
      }
    });
  },
};
