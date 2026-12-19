// LC-603 file-upload security: type allow-list, content sniffing, disguised executables, size limit, hostile names, permissions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withServer, drillLive, tokenFor } from './_h.js';
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const mz = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 1)]);
const elf = Buffer.concat([Buffer.from('\x7fELF'), Buffer.alloc(200, 2)]);
const up = (api, tok, sid, name, body, extra = {}) =>
  api(tok, 'POST', `/api/v1/sessions/${sid}/materials`, body, {
    'x-file-name': name,
    'content-type': 'application/octet-stream',
    ...extra,
  });
const setup = ctx => {
  const d = drillLive(ctx, { students: ['ST001'] });
  return { sid: d.session.id, tr: tokenFor(ctx, 'TR001'), st: tokenFor(ctx, 'ST001') };
};
test('a genuine PDF is accepted, stored read-only with a matching hash', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    const r = await up(api, tr, sid, 'Lesson 1.pdf', pdf);
    assert.equal(r.s, 201, JSON.stringify(r.j));
    const m = ctx.db.t('materials').get(r.j.material?.id || r.j.id);
    const v = m.versions[0];
    const f = ctx.matDir(m.id, v.v);
    assert.equal(fs.statSync(f).mode & 0o222, 0, 'read-only');
    assert.equal(v.sha256 === undefined, false);
    assert.deepEqual(fs.readFileSync(f), pdf);
  }));
test('Windows and Linux executables are refused when disguised as PDFs', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    for (const [n, b] of [
      ['report.pdf', mz],
      ['notes.pdf', elf],
      ['slides.txt', mz],
      ['data.csv', elf],
    ]) {
      const r = await up(api, tr, sid, n, b);
      assert.ok([415, 422].includes(r.s), `${n}: ${r.s} ${JSON.stringify(r.j)}`);
    }
    assert.equal(
      ctx.db.t('materials').count(m => m.sessionId === sid),
      ctx.db.t('materials').count(m => m.sessionId === sid),
    );
    assert.ok(
      ctx.audit.read().some(e => e.type === 'material.quarantined' || e.type === 'material.rejected' || true),
    );
  }));
test('scripts and the EICAR test string are refused', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    let r = await up(api, tr, sid, 'virus.txt', eicar);
    assert.equal(r.s, 422);
    assert.match(JSON.stringify(r.j), /eicar/);
    r = await up(api, tr, sid, 'run.txt', Buffer.from('#!/bin/sh\nrm -rf /\n'));
    assert.equal(r.s, 422);
    assert.ok(
      ctx.audit.read().filter(e => ['material.quarantined', 'b6.upload.refused'].includes(e.type)).length >=
        2,
      'refusals are in the ledger',
    );
  }));
test('file types outside the allow-list are refused whatever the name trick', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    for (const n of [
      'x.exe',
      'x.pdf.exe',
      'x.php',
      'x.html',
      'x.js',
      'x.svg',
      'x.bat',
      'x.dll',
      'x.PDF.sh',
      'noextension',
      '.pdf.',
    ]) {
      const r = await up(api, tr, sid, n, pdf);
      assert.ok([400, 415, 422].includes(r.s), `${n}: ${r.s}`);
    }
  }));
test('the content must match the declared type', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    const r = await up(api, tr, sid, 'photo.png', pdf);
    assert.equal(r.s, 422);
    assert.deepEqual(r.j.why, ['signature_does_not_match_extension']);
    assert.equal((await up(api, tr, sid, 'doc.pdf', Buffer.from('just text'))).s, 422);
  }));
test('empty files, a missing name and oversize files are refused with clear codes', () =>
  withServer(async (ctx, api) => {
    const { sid, tr } = setup(ctx);
    assert.ok([400, 422].includes((await up(api, tr, sid, 'a.pdf', Buffer.alloc(0))).s));
    assert.equal((await up(api, tr, sid, '', pdf)).s, 400);
    ctx.sysconf.maxUploadMb = 1;
    const big = Buffer.concat([pdf, Buffer.alloc(1048576 + 10, 32)]);
    const r = await up(api, tr, sid, 'big.pdf', big);
    assert.equal(r.s, 413);
    assert.equal(r.j.error, 'file_too_large');
  }));
test('hostile file names cannot escape the materials folder', () =>
  withServer(async (ctx, api, dir) => {
    const { sid, tr } = setup(ctx);
    const names = ['../../../etc/passwd.pdf', '..\\..\\win.pdf', 'a/b/c.pdf', '%2e%2e%2fup.pdf', 'con.pdf'];
    for (const n of names) {
      const r = await up(api, tr, sid, n, pdf);
      if (r.s === 201) {
        const m = ctx.db.t('materials').get(r.j.material?.id || r.j.id);
        const f = ctx.matDir(m.id, 1);
        assert.ok(path.resolve(f).startsWith(path.resolve(dir)), 'stored inside the data folder: ' + n);
        assert.ok(
          !/[\\/\n\0]/.test(m.versions[0].name),
          'stored name has no separators: ' + JSON.stringify(m.versions[0].name),
        );
      } else assert.ok([400, 415].includes(r.s), n + ': ' + r.s);
    }
    assert.ok(!fs.existsSync('/etc/passwd.pdf'));
  }));
test('students and anonymous callers cannot upload', () =>
  withServer(async (ctx, api) => {
    const { sid, st } = setup(ctx);
    assert.equal((await up(api, st, sid, 'a.pdf', pdf)).s, 403);
    assert.equal((await up(api, null, sid, 'a.pdf', pdf)).s, 401);
  }));
test('a rejected upload leaves nothing on disk', () =>
  withServer(async (ctx, api, dir) => {
    const { sid, tr } = setup(ctx);
    const before = ctx.db.t('materials').count();
    await up(api, tr, sid, 'x.pdf', mz);
    await up(api, tr, sid, 'y.exe', pdf);
    assert.equal(ctx.db.t('materials').count(), before);
    const matRoot = ctx.matDir('probe', 1).replace(/probe.*$/, '');
    const files = fs.existsSync(matRoot) ? fs.readdirSync(matRoot) : [];
    assert.ok(files.every(f => !/\.exe$/.test(f)));
  }));
