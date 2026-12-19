// B3-134: RFC 6455 WebSocket transport for the existing real-time event stream: a one-time ticket (so tokens never appear in URLs) upgrades to a WebSocket that receives exactly the same events as the SSE stream, with ping/pong heartbeat and frame limits.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const frame = (op, payload) => {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '');
  let h;
  if (p.length < 126) h = Buffer.from([0x80 | op, p.length]);
  else if (p.length < 65536) {
    h = Buffer.alloc(4);
    h[0] = 0x80 | op;
    h[1] = 126;
    h.writeUInt16BE(p.length, 2);
  } else {
    h = Buffer.alloc(10);
    h[0] = 0x80 | op;
    h[1] = 127;
    h.writeBigUInt64BE(BigInt(p.length), 2);
  }
  return Buffer.concat([h, p]);
};
// returns {frames:[{op,payload,fin}], rest} or {error}
export const parseFrames = (buf, max = 65536) => {
  const frames = [];
  let o = 0;
  while (buf.length - o >= 2) {
    const b0 = buf[o],
      b1 = buf[o + 1];
    const fin = !!(b0 & 0x80),
      op = b0 & 15,
      masked = !!(b1 & 0x80);
    let len = b1 & 127,
      p = o + 2;
    if (!masked) return { error: 'unmasked_client_frame', frames };
    if (len === 126) {
      if (buf.length - p < 2) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (buf.length - p < 8) break;
      const big = buf.readBigUInt64BE(p);
      if (big > BigInt(max)) return { error: 'frame_too_large', frames };
      len = Number(big);
      p += 8;
    }
    if (len > max) return { error: 'frame_too_large', frames };
    if (buf.length - p < 4 + len) break;
    const mask = buf.subarray(p, p + 4);
    p += 4;
    const pl = Buffer.from(buf.subarray(p, p + len));
    for (let i = 0; i < len; i++) pl[i] ^= mask[i & 3];
    frames.push({ op, fin, payload: pl });
    o = p + len;
  }
  return { frames, rest: buf.subarray(o) };
};
export const sseToJson = chunk => {
  const s = String(chunk);
  if (s.startsWith(':')) return null;
  let ev = 'message',
    data = '';
  for (const l of s.split('\n')) {
    if (l.startsWith('event: ')) ev = l.slice(7);
    else if (l.startsWith('data: ')) data += l.slice(6);
  }
  let d = data;
  try {
    d = JSON.parse(data);
  } catch {}
  return JSON.stringify({ event: ev, data: d });
};
export default {
  id: 'websocket-gateway',
  order: 200,
  group: 'platform',
  codes: {
    'B3-134': [
      'P',
      'WebSocket gateway: ticket-authenticated RFC 6455 transport carrying the same events as SSE',
      'server side only: the shipped browser client still uses SSE; one-way push plus ping, client messages are ignored',
    ],
  },
  closes: {
    'LC-545': [
      'P',
      'Real-time signaling over SSE and, now, a WebSocket gateway for events; client→server signalling still uses POST',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'WebSocket gateway',
    summary:
      'A client calls the ticket endpoint (authenticated), then opens wss://…/api/v1/sessions/{id}/ws?ticket=… within 30 seconds. The ticket works once. Access rules, device policy and event content are exactly those of the SSE stream because the same code path serves both.',
    actions: [
      {
        id: 'status',
        label: 'Status',
        method: 'GET',
        path: '/api/v1/b3/ws/status',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const tickets = new Map();
    const conns = new Set();
    let opened = 0,
      rejected = 0;
    ctx.route('POST', '/api/v1/sessions/:sid/b3/ws-ticket', { need: 'access' }, r => {
      const t = crypto.randomBytes(24).toString('base64url');
      tickets.set(t, { userId: r.user.id, sid: r.session.id, exp: Date.now() + 30000 });
      for (const [k, v] of tickets) if (v.exp < Date.now()) tickets.delete(k);
      return { ticket: t, expiresInS: 30, path: `/api/v1/sessions/${r.session.id}/ws?ticket=${t}` };
    });
    ctx.route('GET', '/api/v1/b3/ws/status', { need: 'any', roles: ['admin'] }, () => ({
      openConnections: conns.size,
      opened,
      rejected,
      pendingTickets: tickets.size,
    }));
    const fail = (socket, code, msg) => {
      rejected++;
      try {
        socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      } catch {}
      socket.destroy();
    };
    ctx.server.on('upgrade', async (req, socket) => {
      let url;
      try {
        url = new URL(req.url, 'http://x');
      } catch {
        return socket.destroy();
      }
      const m = url.pathname.match(/^\/api\/v1\/sessions\/([^/]+)\/ws$/);
      if (!m) return socket.destroy();
      socket.on('error', () => {});
      try {
        if (
          String(req.headers.upgrade).toLowerCase() !== 'websocket' ||
          req.headers['sec-websocket-version'] !== '13' ||
          !req.headers['sec-websocket-key']
        )
          return fail(socket, 400, 'Bad Request');
        const origin = req.headers.origin;
        if (
          origin &&
          new URL(origin).host !== req.headers.host &&
          !(ctx.b11?.originAllowed ? ctx.b11.originAllowed(origin) : ctx.cfg.allowedOrigins.includes(origin))
        )
          return fail(socket, 403, 'Forbidden');
        const t = tickets.get(url.searchParams.get('ticket'));
        tickets.delete(url.searchParams.get('ticket'));
        if (!t || t.exp < Date.now() || t.sid !== m[1]) return fail(socket, 401, 'Unauthorized');
        const user = ctx.db.t('users').get(t.userId);
        const session = ctx.db.t('sessions').get(m[1]);
        if (!user?.active || !session) return fail(socket, 401, 'Unauthorized');
        const cls = ctx.db.t('classes').get(session.classId);
        const route = ctx.routeTable.find(x => x.method === 'GET' && x.p === '/api/v1/sessions/:sid/events');
        const fakeReq = new EventEmitter();
        let started = false;
        let buf = Buffer.alloc(0);
        const key = req.headers['sec-websocket-key'];
        const send = d => {
          if (!socket.destroyed) socket.write(d);
        };
        const res = {
          writeHead() {
            started = true;
            send(
              `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto
                .createHash('sha1')
                .update(key + GUID)
                .digest('base64')}\r\n\r\n`,
            );
          },
          write(chunk) {
            if (!started) return;
            const j = sseToJson(chunk);
            if (j === null) send(frame(9, ''));
            else send(frame(1, j));
          },
          end() {
            if (started) send(frame(8, Buffer.from([0x03, 0xe8])));
            socket.end();
          },
        };
        const r = {
          method: 'GET',
          path: url.pathname,
          params: { sid: session.id },
          query: Object.fromEntries(url.searchParams),
          headers: req.headers,
          res,
          req: fakeReq,
          ip: req.socket.remoteAddress,
          correlationId: 'ws_' + crypto.randomBytes(4).toString('hex'),
          ctx,
          body: {},
          route,
          user,
          session,
          cls,
          access: ctx.authz.resolve(user, session, cls),
          member: ctx.seats.activeMember(session.id, user.id),
        };
        ctx.rbac.require(r, 'access');
        await route.handler(r);
        if (!started) return fail(socket, 500, 'Internal Server Error');
        opened++;
        conns.add(socket);
        socket.on('data', d => {
          buf = Buffer.concat([buf, d]);
          const p = parseFrames(buf);
          if (p.error) {
            send(frame(8, Buffer.from([0x03, 0xea])));
            return socket.end();
          }
          buf = p.rest;
          for (const f of p.frames) {
            if (f.op === 8) {
              send(frame(8, f.payload.subarray(0, 2)));
              socket.end();
            } else if (f.op === 9) send(frame(10, f.payload));
            else if (f.op === 1) {
              try {
                const j = JSON.parse(f.payload.toString());
                if (j.type === 'ping')
                  send(frame(1, JSON.stringify({ event: 'pong', data: { ts: Date.now() } })));
                else if (j.type === 'rpc')
                  ctx.b11?.wsRpc?.({
                    user,
                    session,
                    msg: j,
                    reply: o => send(frame(1, JSON.stringify({ event: 'rpc.result', data: o }))),
                    socket,
                  });
              } catch {}
            }
          }
        });
        socket.on('close', () => {
          conns.delete(socket);
          fakeReq.emit('close');
        });
      } catch (e) {
        if (socket.destroyed) return;
        const code = e.status || 500;
        fail(socket, code, code === 403 ? 'Forbidden' : code === 409 ? 'Conflict' : 'Error');
      }
    });
  },
};
