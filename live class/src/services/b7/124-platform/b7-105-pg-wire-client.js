// B7-105: a dependency-free PostgreSQL client (wire protocol 3, SCRAM-SHA-256, optional TLS, simple queries) for the database move that earlier batches left open.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { svc, get, kv } from '../../../lib/b7.js';
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const sha = d => crypto.createHash('sha256').update(d).digest();
export const scram = ({ password, salt, iterations, clientFirstBare, serverFirst, clientFinalNoProof }) => {
  const salted = crypto.pbkdf2Sync(
    Buffer.from(password.normalize('NFKC')),
    Buffer.from(salt, 'base64'),
    iterations,
    32,
    'sha256',
  );
  const ck = hmac(salted, 'Client Key'),
    sk = sha(ck);
  const auth = clientFirstBare + ',' + serverFirst + ',' + clientFinalNoProof;
  const sig = hmac(sk, auth);
  const proof = Buffer.from(ck.map((b, i) => b ^ sig[i]));
  return {
    proof: proof.toString('base64'),
    serverSignature: hmac(hmac(salted, 'Server Key'), auth).toString('base64'),
  };
};
export const lit = s => {
  const t = String(s);
  if (t.includes('\0')) throw new Error('nul_in_literal');
  return "'" + t.replace(/'/g, "''") + "'";
};
const OIDS = {
  16: v => v === 't',
  20: v => (Number.isSafeInteger(+v) ? +v : v),
  21: Number,
  23: Number,
  700: Number,
  701: Number,
  114: JSON.parse,
  3802: JSON.parse,
};
export class PgClient {
  constructor(url) {
    const u = new URL(url);
    this.o = {
      host: u.hostname,
      port: +u.port || 5432,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.slice(1) || u.username,
      ssl: u.searchParams.get('sslmode') === 'require',
    };
    this.buf = Buffer.alloc(0);
    this.q = Promise.resolve();
  }
  _msg(type, body) {
    const h = Buffer.alloc(5);
    h[0] = type.charCodeAt(0);
    h.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([h, body]);
  }
  _read() {
    return new Promise((res, rej) => {
      const tryParse = () => {
        if (this.buf.length >= 5) {
          const len = this.buf.readInt32BE(1);
          if (this.buf.length >= len + 1) {
            const m = { t: String.fromCharCode(this.buf[0]), d: this.buf.subarray(5, len + 1) };
            this.buf = this.buf.subarray(len + 1);
            this.sock.off('data', onData);
            this.sock.off('error', onErr);
            return res(m);
          }
        }
      };
      const onData = d => {
        this.buf = Buffer.concat([this.buf, d]);
        tryParse();
      };
      const onErr = e => {
        this.sock.off('data', onData);
        rej(e);
      };
      this.sock.on('data', onData);
      this.sock.once('error', onErr);
      tryParse();
    });
  }
  static err(d) {
    const f = {};
    let p = 0;
    while (p < d.length && d[p]) {
      const k = String.fromCharCode(d[p]);
      const e = d.indexOf(0, p + 1);
      f[k] = d.toString('utf8', p + 1, e);
      p = e + 1;
    }
    return new Error(`pg ${f.C || ''}: ${f.M || 'error'}`);
  }
  async connect() {
    let sock = await new Promise((res, rej) => {
      const s = net.connect(this.o.port, this.o.host, () => res(s));
      s.once('error', rej);
      s.setTimeout(15000, () => s.destroy(new Error('pg_timeout')));
    });
    if (this.o.ssl) {
      sock.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]));
      const r = await new Promise(res => sock.once('data', res));
      if (r[0] !== 83) throw new Error('server_refused_tls');
      sock = await new Promise((res, rej) => {
        // LC_PG_CA_B64: base64 PEM of the CA the server's certificate chains to (verified, preferred).
        // LC_PG_TLS_VERIFY=0: encrypt but do not verify the server certificate (what libpq's sslmode=require does).
        const ca = process.env.LC_PG_CA_B64 ? Buffer.from(process.env.LC_PG_CA_B64, 'base64').toString('utf8') : undefined;
        const t = tls.connect({ socket: sock, servername: this.o.host, ca, rejectUnauthorized: process.env.LC_PG_TLS_VERIFY !== '0' }, () => res(t));
        t.once('error', rej);
      });
    }
    this.sock = sock;
    const params = Buffer.concat([Buffer.from(`user\0${this.o.user}\0database\0${this.o.database}\0\0`)]);
    const sm = Buffer.alloc(8);
    sm.writeInt32BE(params.length + 8, 0);
    sm.writeInt32BE(196608, 4);
    sock.write(Buffer.concat([sm, params]));
    const nonce = crypto.randomBytes(18).toString('base64');
    const bare = `n=*,r=${nonce}`;
    let serverFirst = null,
      expect = null,
      noProof = null;
    for (;;) {
      const m = await this._read();
      if (m.t === 'E') throw PgClient.err(m.d);
      if (m.t === 'Z') return this;
      if (m.t !== 'R') continue;
      const k = m.d.readInt32BE(0);
      if (k === 0) continue;
      if (k === 3) {
        sock.write(this._msg('p', Buffer.from(this.o.password + '\0')));
        continue;
      }
      if (k === 10) {
        const first = Buffer.from('n,,' + bare);
        const mech = Buffer.from('SCRAM-SHA-256\0');
        const len = Buffer.alloc(4);
        len.writeInt32BE(first.length);
        sock.write(this._msg('p', Buffer.concat([mech, len, first])));
        continue;
      }
      if (k === 11) {
        serverFirst = m.d.toString('utf8', 4);
        const p = Object.fromEntries(serverFirst.split(',').map(x => [x[0], x.slice(2)]));
        if (!p.r.startsWith(nonce)) throw new Error('scram_nonce_mismatch');
        noProof = 'c=biws,r=' + p.r;
        const out = scram({
          password: this.o.password,
          salt: p.s,
          iterations: +p.i,
          clientFirstBare: bare,
          serverFirst,
          clientFinalNoProof: noProof,
        });
        expect = out.serverSignature;
        sock.write(this._msg('p', Buffer.from(noProof + ',p=' + out.proof)));
        continue;
      }
      if (k === 12) {
        const v = m.d.toString('utf8', 4);
        if (v !== 'v=' + expect) throw new Error('scram_server_signature_mismatch');
        continue;
      }
      throw new Error('pg_auth_method_' + k);
    }
  }
  query(sql) {
    const run = async () => {
      this.sock.write(this._msg('Q', Buffer.from(sql + '\0')));
      let cols = [],
        rows = [],
        tag = null,
        err = null;
      for (;;) {
        const m = await this._read();
        if (m.t === 'T') {
          const n = m.d.readInt16BE(0);
          cols = [];
          let p = 2;
          for (let i = 0; i < n; i++) {
            const e = m.d.indexOf(0, p);
            const name = m.d.toString('utf8', p, e);
            const oid = m.d.readInt32BE(e + 7);
            cols.push({ name, oid });
            p = e + 19;
          }
        } else if (m.t === 'D') {
          const n = m.d.readInt16BE(0);
          let p = 2;
          const row = {};
          for (let i = 0; i < n; i++) {
            const l = m.d.readInt32BE(p);
            p += 4;
            if (l < 0) row[cols[i].name] = null;
            else {
              const v = m.d.toString('utf8', p, p + l);
              p += l;
              row[cols[i].name] = OIDS[cols[i].oid] ? OIDS[cols[i].oid](v) : v;
            }
          }
          rows.push(row);
        } else if (m.t === 'C') tag = m.d.toString('utf8', 0, m.d.length - 1);
        else if (m.t === 'E') err = PgClient.err(m.d);
        else if (m.t === 'Z') {
          if (err) throw err;
          return { rows, tag };
        }
      }
    };
    const p = this.q.then(run, run);
    this.q = p.catch(() => {});
    return p;
  }
  close() {
    try {
      this.sock.write(this._msg('X', Buffer.alloc(0)));
      this.sock.end();
    } catch {}
  }
}
export default svc({
  id: 'pg-wire-client',
  code: 'B7-105',
  group: 'platform7',
  order: 987,
  who: ['admin'],
  st: 'K',
  name: 'PostgreSQL wire client: SCRAM-SHA-256 login and simple queries with no external package',
  limit:
    'TEST AGAINST A REAL POSTGRESQL (version 12 or newer): set LC_PG_URL=postgres://user:pass@host:5432/db (add ?sslmode=require for TLS) and press “Test connection”. The SCRAM-SHA-256 proof and server signature are verified against the published RFC 7677 test vector; the socket, TLS and message framing have never talked to a real server.',
  summary:
    'Implements the parts of the PostgreSQL protocol needed here: startup, cleartext or SCRAM-SHA-256 authentication, the simple query protocol, row decoding for integers, booleans and JSON, and error messages. “Test connection” connects with LC_PG_URL, runs SELECT version(), and closes. The replicator service uses this client.',
  actions: [get('Test connection', '/api/v1/b7/platform/pg/ping', kv(), { who: ['admin'] })],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.PgClient = PgClient;
    ctx.route('GET', '/api/v1/b7/platform/pg/ping', { need: 'admin' }, async () => {
      if (!process.env.LC_PG_URL) return { configured: false, note: 'Set LC_PG_URL to test.' };
      const c = new PgClient(process.env.LC_PG_URL);
      const t0 = Date.now();
      try {
        await c.connect();
        const r = await c.query('SELECT version() AS v');
        return { configured: true, ok: true, ms: Date.now() - t0, version: r.rows[0].v };
      } catch (e) {
        return { configured: true, ok: false, error: String(e.message).slice(0, 200) };
      } finally {
        c.close();
      }
    });
  },
});
