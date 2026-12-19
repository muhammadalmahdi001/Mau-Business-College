// Collaborative documents: persistence + the real-time WebSocket hub (/ws/collab?doc=ID&token=JWT-like token).
import { Doc, validOp } from "./lib/crdt.mjs";
import { acceptUpgrade, refuse } from "./lib/ws.mjs";
import { verify } from "./auth.mjs";
import { Bucket } from "./lib/ratelimit.mjs";
import { VErr } from "./util.mjs";
export const MAX_DOC_OPS = 60000,
  DOC_RE = /^[\w.-]{1,60}$/;
const S = (store) => store.scope("collab");
export const loadRecord = (store, id) => S(store).get(`doc:${id}`) || null;
export function openDoc(store, id, user, { open = false } = {}) {
  if (!DOC_RE.test(id)) throw new VErr("document id must be 1-60 letters, digits, . _ -");
  let rec = loadRecord(store, id);
  if (!rec) {
    rec = {
      id,
      owner: user.id,
      open: !!open,
      members: [user.id],
      rev: 0,
      ops: [],
      createdAt: new Date().toISOString(),
    };
    S(store).put(`doc:${id}`, rec);
    store.audit(user.id, "collab.create", id, { open: !!open });
  }
  return rec;
}
export const canAccess = (rec, user) =>
  ["trainer", "admin"].includes(user.role) || rec.open || rec.members.includes(user.id);
export function appendOps(store, id, ops) {
  const rec = loadRecord(store, id);
  if (rec.ops.length + ops.length > MAX_DOC_OPS)
    throw new VErr(`document is full (${MAX_DOC_OPS} operations): start a new document`);
  rec.ops.push(...ops);
  rec.rev++;
  S(store).put(`doc:${id}`, rec);
  return rec;
}
export const replica = (rec, site = "server") => Doc.replay(rec.ops, site);
// Apply HTTP-style edit as a pseudo-site and persist.
export function applyEdit(store, id, user, { pos, insert = "", del = 0 }) {
  const rec = loadRecord(store, id),
    d = replica(rec, `http.${user.id}`.slice(0, 60)),
    ops = [];
  if (del) ops.push(...d.deleteAt(pos, del));
  if (insert) ops.push(...d.insertAt(pos, insert));
  if (ops.length) appendOps(store, id, ops);
  return { ops: ops.length, text: d.text() };
}
export function attachCollab(server, store, { base = "" } = {}) {
  const rooms = new Map();
  let seq = 0;
  const room = (id) => {
    if (!rooms.has(id)) {
      const rec = loadRecord(store, id);
      rooms.set(id, { id, doc: replica(rec), rev: rec.rev, conns: new Set() });
    }
    return rooms.get(id);
  };
  server.on("upgrade", (req, socket) => {
    try {
      const url = new URL(req.url, "http://x");
      let p = url.pathname;
      if (base && p.startsWith(base)) p = p.slice(base.length);
      if (p !== "/ws/collab") return refuse(socket, 404, "Not Found");
      let user;
      try {
        user = verify(url.searchParams.get("token"));
      } catch {
        return refuse(socket, 401, "Unauthorized");
      }
      const id = url.searchParams.get("doc") || "";
      if (!DOC_RE.test(id)) return refuse(socket, 400, "Bad Request");
      let rec = loadRecord(store, id);
      if (!rec) {
        if (url.searchParams.get("create") !== "1") return refuse(socket, 404, "Not Found");
        rec = openDoc(store, id, user, { open: url.searchParams.get("open") === "1" });
      }
      if (!canAccess(rec, user)) return refuse(socket, 403, "Forbidden");
      const conn = acceptUpgrade(req, socket);
      if (!conn) return;
      const rm = room(id);
      if (rm.rev !== rec.rev) {
        rm.doc = replica(rec);
        rm.rev = rec.rev;
      }
      const site = `${user.id}.${++seq}`.slice(0, 60),
        bucket = new Bucket(400, 200),
        me = { conn, user, site, cursor: null };
      rm.conns.add(me);
      const others = () => [...rm.conns].filter((c) => c !== me),
        bcast = (m) => {
          const t = JSON.stringify(m);
          for (const c of others()) c.conn.send(t);
        };
      conn.send(
        JSON.stringify({
          type: "hello",
          site,
          doc: id,
          rev: rm.rev,
          text: rm.doc.text(),
          ops: loadRecord(store, id).ops,
          peers: others().map((c) => ({ site: c.site, user: c.user.id, cursor: c.cursor })),
        }),
      );
      bcast({ type: "join", site, user: user.id });
      const hb = setInterval(() => conn.ping(), 25000);
      hb.unref();
      conn.onmessage = (txt) => {
        if (!bucket.take(site).ok) return conn.close(1008, "rate limit");
        let m;
        try {
          m = JSON.parse(txt);
        } catch {
          return conn.send(JSON.stringify({ type: "error", error: "message must be JSON" }));
        }
        if (m.type === "cursor") {
          me.cursor = Number.isInteger(m.pos) ? m.pos : null;
          return bcast({ type: "cursor", site, user: user.id, pos: me.cursor });
        }
        if (m.type !== "ops" || !Array.isArray(m.ops) || m.ops.length === 0 || m.ops.length > 2000)
          return conn.send(
            JSON.stringify({ type: "error", error: 'expected {type:"ops", ops:[1..2000]}' }),
          );
        const fresh = loadRecord(store, id);
        if (fresh.rev !== rm.rev) {
          rm.doc = replica(fresh);
          rm.rev = fresh.rev;
        }
        for (const o of m.ops) {
          if (!validOp(o))
            return conn.send(
              JSON.stringify({ type: "error", error: "malformed operation rejected" }),
            );
          if (o.t === "i" && o.id[1] !== site)
            return conn.send(
              JSON.stringify({
                type: "error",
                error: `operation site must be your assigned site "${site}"`,
              }),
            );
        }
        const accepted = [];
        for (const o of m.ops) if (rm.doc.apply(o) !== "duplicate") accepted.push(o);
        if (!accepted.length) return;
        try {
          const r = appendOps(store, id, accepted);
          rm.rev = r.rev;
        } catch (e) {
          return conn.send(JSON.stringify({ type: "error", error: e.message }));
        }
        bcast({ type: "ops", site, ops: accepted });
        conn.send(JSON.stringify({ type: "ack", rev: rm.rev, n: accepted.length }));
      };
      conn.onclose = () => {
        clearInterval(hb);
        rm.conns.delete(me);
        bcast({ type: "leave", site });
        if (!rm.conns.size) rooms.delete(id);
      };
    } catch {
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
    }
  });
  const closeAll = () => {
    for (const r of [...rooms.values()])
      for (const c of [...r.conns]) c.conn.close(1001, "server closing");
  };
  const origClose = server.close.bind(server);
  server.close = (cb) => {
    closeAll();
    return origClose(cb);
  }; // upgraded sockets are not tracked by http.Server, so close them first or close() never completes
  return { rooms, closeAll };
}
