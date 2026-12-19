// B12-003: the JSON data file and the secrets file are encrypted at rest (AES-256-GCM, key from LC_AT_REST_KEY, never stored in the data folder). Covers the plaintext part of LC-380.
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, act } from '../../../lib/b12.js';
import { isEncrypted, open, seal, keysFor, shred } from '../../../core/atrest.js';
const SNAP = /^(pre-v\d+-\d+\.json)$/;
export default multi({
  id: 'store-at-rest',
  code: 'B12-003',
  group: 'rest12',
  order: 5003,
  who: ['admin'],
  st: 'B',
  name: 'Encrypted data file and secrets file (at rest)',
  summary:
    'With LC_AT_REST_KEY set, the whole JSON data file (people, classes, attendance, chat) and the secrets file are written as AES-256-GCM envelopes; an old plaintext file is encrypted on the first start and the plaintext copy is overwritten with zeros. A wrong or missing key stops the server with a clear message instead of starting empty. Key rotation: set the new key in LC_AT_REST_KEY and the old one in LC_AT_REST_KEY_PREVIOUS, restart, press “Re-encrypt now”, then drop the old key.',
  actions: [
    sget(
      'Encryption status',
      '/api/v1/b12/rest/status',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'rewrite',
      'Re-encrypt now',
      'POST',
      '/api/v1/b12/rest/rewrite',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        confirm: 'Rewrite the data file, the secrets file and all old snapshots with the current key?',
      },
    ),
    act(
      'verify',
      'Prove a restart would work',
      'POST',
      '/api/v1/b12/rest/verify',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const dir = ctx.cfg.dataDir;
    const readMaybeEncrypted = f => {
      const buf = fs.readFileSync(f);
      if (!isEncrypted(buf)) return { text: buf.toString('utf8'), encrypted: false };
      const x = open(buf, ctx.db.keys, path.basename(f));
      return { text: x.plain.toString('utf8'), encrypted: true, usedPrevious: x.usedPrevious };
    };
    const dbf = path.join(dir, 'db.json'),
      sf = path.join(dir, 'secrets.json');
    const head = f => {
      try {
        return isEncrypted(fs.readFileSync(f)) ? 'encrypted' : 'plaintext';
      } catch {
        return 'missing';
      }
    };
    const leftovers = () => {
      const out = [];
      const md = path.join(dir, 'migrations');
      if (fs.existsSync(md))
        for (const f of fs.readdirSync(md))
          if (SNAP.test(f) && head(path.join(md, f)) === 'plaintext') out.push('migrations/' + f);
      for (const f of fs.readdirSync(dir))
        if (/^db\.json\.before-rollback-\d+$/.test(f) && head(path.join(dir, f)) === 'plaintext') out.push(f);
      if (fs.existsSync(dbf + '.tmp') && head(dbf + '.tmp') === 'plaintext') out.push('db.json.tmp');
      return out;
    };
    const status = () => {
      const k = ctx.db.keys || keysFor(dir);
      return {
        keyConfigured: !!k.on,
        previousKeyConfigured: !!k.previous,
        dataFile: head(dbf),
        secretsFile: head(sf),
        startedFromPlaintext: !!ctx.db.atRest?.migratedFromPlaintext,
        plaintextShredded: !!ctx.db.atRest?.plaintextShredded,
        startedWithPreviousKey: !!ctx.db.atRest?.usedPreviousKey,
        lastEncryptedWriteAt: ctx.db.atRest?.lastEncryptedWriteAt || null,
        plaintextLeftovers: leftovers(),
        verdict: !k.on
          ? 'NOT PROTECTED: set LC_AT_REST_KEY and restart'
          : head(dbf) !== 'encrypted'
            ? 'key set but the data file has not been rewritten yet'
            : leftovers().length
              ? 'data file encrypted; old plaintext snapshots remain'
              : 'protected',
      };
    };
    ctx.atRest = { status, leftovers };
    ctx.route('GET', '/api/v1/b12/rest/status', { need: 'admin' }, () => ({ result: status() }));
    ctx.route('POST', '/api/v1/b12/rest/rewrite', { need: 'admin' }, r => {
      const k = ctx.db.keys;
      if (!k.on)
        throw new ctx.HttpError(409, 'at_rest_key_not_configured', {
          hint: 'set LC_AT_REST_KEY (64 hex characters or a 16+ character pass-phrase) and restart',
        });
      let n = 0;
      ctx.db.flush();
      n++;
      const sec = readMaybeEncrypted(sf);
      if (!sec.encrypted || sec.usedPrevious) {
        fs.writeFileSync(sf, seal(sec.text, k.current, 'secrets.json'), { mode: 0o600 });
        n++;
      }
      const md = path.join(dir, 'migrations');
      const snaps = [];
      if (fs.existsSync(md))
        for (const f of fs.readdirSync(md)) if (SNAP.test(f)) snaps.push(path.join(md, f));
      for (const f of fs.readdirSync(dir))
        if (/^db\.json\.before-rollback-\d+$/.test(f)) snaps.push(path.join(dir, f));
      for (const f of snaps) {
        const x = readMaybeEncrypted(f);
        if (x.encrypted && !x.usedPrevious) continue;
        const tmp = f + '.enc';
        fs.writeFileSync(tmp, seal(x.text, k.current, path.basename(f)), { mode: 0o600 });
        if (!x.encrypted) shred(f);
        fs.renameSync(tmp, f);
        n++;
      }
      ctx.log.audit(r, 'at_rest.rewritten', { files: n });
      return { result: { rewritten: n, status: status() } };
    });
    ctx.route('POST', '/api/v1/b12/rest/verify', { need: 'admin' }, r => {
      ctx.db.flush();
      const got = readMaybeEncrypted(dbf);
      const disk = JSON.parse(got.text);
      const rows = Object.keys(disk).filter(t => Array.isArray(disk[t]));
      const diff = rows.filter(
        t => (ctx.db.tables[t] ? ctx.db.tables[t].count() : disk[t].length) !== disk[t].length,
      );
      return {
        result: {
          fileEncrypted: got.encrypted,
          tablesOnDisk: rows.length,
          tablesDifferent: diff,
          restartWouldWork: diff.length === 0,
          secretsReadable: !!JSON.parse(readMaybeEncrypted(sf).text).tokenSecret,
        },
      };
    });
  },
});
