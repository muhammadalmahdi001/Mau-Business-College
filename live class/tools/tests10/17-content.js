// Tests for B10-022 (slide converter), B10-023 (page renderer) and B10-024 (automatic captions against a stand-in recognition server).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { run } from '../../src/lib/b10-ffmpeg.js';
import { segmentsToCues } from '../../src/services/b10/416-content/b10-024-asr-captions.js';
import { mkClass, ended } from '../lib/mk8.js';
import { past } from '../lib/iso9.js';
import { hasBrowser, launch, pageAs } from '../lib/pw.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const P = (p, b, tok = tr.token) => call(tok, 'POST', p, b);
  const cls = mkClass(ctx, { title: 'Content10', lead: 'TR001' });
  const s = ended(ctx, cls, past(2));
  const S = `/api/v1/sessions/${s.id}`;
  const tmp = path.join(ctx.cfg.dataDir, 'c10');
  fs.mkdirSync(tmp, { recursive: true });
  const addMat = (title, ext, buf) => {
    const m = ctx.db.t('materials').insert({
      sessionId: s.id,
      title,
      status: 'published',
      audience: 'all',
      versions: [],
      currentVersion: 1,
    });
    const f = ctx.matDir(m.id, 1);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, buf);
    ctx.db.t('materials').update(m.id, {
      versions: [
        {
          v: 1,
          name: title,
          ext,
          size: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
          by: ctx.kit.leadIdOf(s),
          at: Date.now(),
        },
      ],
    });
    return m;
  };
  // a two-slide deck: flat ODP -> PPTX through LibreOffice
  const pg = (n, txt) =>
    `<draw:page draw:name="p${n}" draw:master-page-name="Default"><draw:frame svg:width="20cm" svg:height="3cm" svg:x="2cm" svg:y="2cm"><draw:text-box><text:p>${txt}</text:p></draw:text-box></draw:frame></draw:page>`;
  const fodp = `<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.presentation"><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="pm1"/></office:master-styles><office:body><office:presentation>${pg(1, 'Hello class')}${pg(2, 'Second slide')}</office:presentation></office:body></office:document>`;
  fs.writeFileSync(path.join(tmp, 'deck.fodp'), fodp);
  let made = true;
  try {
    execFileSync(
      'soffice',
      [
        '--headless',
        '--norestore',
        '-env:UserInstallation=file://' + path.join(tmp, 'prof'),
        '--convert-to',
        'pptx',
        '--outdir',
        tmp,
        path.join(tmp, 'deck.fodp'),
      ],
      { timeout: 120000, stdio: 'pipe' },
    );
  } catch {
    made = false;
  }
  const pptx = path.join(tmp, 'deck.pptx');
  ok(made && fs.existsSync(pptx), 'B10-022 test deck could be generated');
  const deck = addMat('Lesson 1.pptx', 'pptx', fs.readFileSync(pptx));
  const txt = addMat('notes.txt', 'txt', Buffer.from('plain'));
  ok(
    (await P(`${S}/b10/presentation/convert`, { materialId: deck.id }, st1.token)).s === 403,
    'B10-022 a student cannot convert',
  );
  ok(
    (await P(`${S}/b10/presentation/convert`, { materialId: txt.id })).s === 415,
    'B10-022 a text file is refused as not convertible',
  );
  ok(
    (await P(`${S}/b10/presentation/convert`, { materialId: 'nope' })).s === 404,
    'B10-022 unknown material is 404',
  );
  const r = await P(`${S}/b10/presentation/convert`, { materialId: deck.id });
  ok(
    r.s === 201 && r.j.pages === 2 && /^[0-9a-f]{64}$/.test(r.j.sha256),
    'B10-022 conversion gives a 2-page PDF material: ' + JSON.stringify(r.j),
  );
  const nm = ctx.db.t('materials').get(r.j.materialId);
  const nf = ctx.matDir(nm.id, 1);
  ok(
    nm.title === 'Lesson 1 (slides)' &&
      nm.convertedFrom === deck.id &&
      fs.readFileSync(nf).subarray(0, 5).toString() === '%PDF-' &&
      nm.versions[0].ext === 'pdf' &&
      ctx.db.t('materials').get(deck.id).versions.length === 1,
    'B10-022 new published PDF material, original untouched',
  );
  ok(
    fs.readFileSync(ctx.audit.file, 'utf8').includes('b10.slides_converted'),
    'B10-022 conversion is in the ledger',
  );
  // B10-023
  const L = W.live.session;
  const stuTok = st1.token;
  const stu = { externalId: 'ST001' };
  const dk = addMat('Live deck.pptx', 'pptx', fs.readFileSync(pptx));
  ctx.db.t('materials').update(dk.id, { sessionId: W.live.session.id });
  const lm = addMat('Lesson live.pdf', 'pdf', fs.readFileSync(nf));
  ctx.db.t('materials').update(lm.id, {
    sessionId: L.id,
    versions: [{ ...ctx.db.t('materials').get(lm.id).versions[0], pages: 2 }],
  });
  const SL = `/api/v1/sessions/${L.id}`;
  const base = `${SL}/b10/presentation/${lm.id}`;
  const nmId = lm.id;
  let i = await call(stuTok, 'GET', base + '/info');
  ok(i.s === 200 && i.j.pages === 2, 'B10-023 info reports the page count');
  const png = async (n, tok = stuTok, q = '') => {
    const res = await fetch(t.base + `${base}/page/${n}${q}`, {
      headers: { authorization: 'Bearer ' + tok },
    });
    return {
      s: res.status,
      type: res.headers.get('content-type'),
      pages: res.headers.get('x-page-count'),
      buf: Buffer.from(await res.arrayBuffer()),
    };
  };
  const p1 = await png(1),
    p2 = await png(2);
  ok(
    p1.s === 200 &&
      p1.type === 'image/png' &&
      p1.pages === '2' &&
      p1.buf.subarray(1, 4).toString() === 'PNG' &&
      p1.buf.length > 1000,
    'B10-023 page 1 is a PNG with the page-count header',
  );
  ok(p1.buf.compare(p2.buf) !== 0, 'B10-023 page 2 differs from page 1');
  const small = await png(1, stuTok, '?dpi=60');
  ok(
    small.s === 200 && small.buf.readUInt32BE(16) < p1.buf.readUInt32BE(16),
    'B10-023 a lower dpi renders a narrower image',
  );
  ok(
    (await png(3)).s === 404 && (await png(0)).s === 404 && (await png('x')).s === 404,
    'B10-023 pages outside the document are 404',
  );
  ok(
    (await call(stuTok, 'GET', `${SL}/b10/presentation/${dk.id}/page/1`)).s === 415,
    'B10-023 only PDFs are rendered',
  );
  const other = mkClass(ctx, { title: 'Other', lead: 'TR002' });
  const so = ended(ctx, other, past(1));
  ok(
    (await call(stuTok, 'GET', `/api/v1/sessions/${so.id}/b10/presentation/${nm.id}/page/1`)).s >= 403,
    'B10-023 a person outside the class cannot render it',
  );
  ctx.db.t('materials').update(lm.id, { audience: [ctx.identity.ensure('ST002').id] });
  ok((await png(1)).s === 403, 'B10-023 a material not shared with the student is refused');
  ctx.db.t('materials').update(lm.id, { audience: 'all' });
  if (hasBrowser()) {
    const br = await launch();
    try {
      const Q = await pageAs(t, br, stu.externalId, '/', { context: {} });
      await Q.page.addInitScript(() => {
        Object.defineProperty(navigator, 'pdfViewerEnabled', { get: () => false });
      });
      await Q.page.goto(t.base + '/');
      const out = await Q.page.evaluate(
        async ([sid, mid]) => {
          const { api } = await import('/js/api.js');
          const r = await fetch(`/api/v1/sessions/${sid}/b10/presentation/${mid}/page/2`, {
            headers: { authorization: 'Bearer ' + api.token },
          });
          const b = await r.blob();
          const img = new Image();
          img.src = URL.createObjectURL(b);
          await img.decode();
          return {
            pdf: navigator.pdfViewerEnabled,
            w: img.naturalWidth,
            h: img.naturalHeight,
            pages: r.headers.get('x-page-count'),
          };
        },
        [L.id, lm.id],
      );
      ok(
        out.pdf === false && out.w > 300 && out.h > 150 && out.pages === '2',
        'B10-023 a browser without a PDF viewer receives and decodes the page image: ' + JSON.stringify(out),
      );
      await Q.ctx.close();
    } finally {
      await br.close();
    }
  } else ok(false, 'B10-023 Chromium not available');
  // B10-024
  const dir = ctx.recDir('b10asr');
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 'rec.webm');
  await run([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x120:rate=5:duration=7',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=500:duration=7',
    '-c:v',
    'libvpx',
    '-b:v',
    '100k',
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    '-c:a',
    'libopus',
    src,
  ]);
  const rec = ctx.db.t('recordings').insert({
    sessionId: s.id,
    state: 'complete',
    startedBy: ctx.kit.leadIdOf(s),
    chunks: [],
    startedAt: Date.now() - 9e6,
    file: src,
    sha256: 'x',
    bytes: 1,
    durationMs: 7000,
    totalChunks: 0,
    missing: [],
  });
  const silent = path.join(dir, 'silent.webm');
  await run([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x120:rate=5:duration=2',
    '-c:v',
    'libvpx',
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    silent,
  ]);
  const rec2 = ctx.db.t('recordings').insert({
    sessionId: s.id,
    state: 'complete',
    startedBy: ctx.kit.leadIdOf(s),
    chunks: [],
    startedAt: Date.now(),
    file: silent,
    sha256: 'y',
    bytes: 1,
    durationMs: 2000,
    totalChunks: 0,
    missing: [],
  });
  const G = id => `${S}/recordings/${id}/b10/captions/generate`;
  delete process.env.LC_ASR_URL;
  ok((await P(G(rec.id), {})).s === 501, 'B10-024 without a recognition service the answer is 501');
  const seen = [];
  const asr = http
    .createServer((q, res) => {
      const ch = [];
      q.on('data', c => ch.push(c));
      q.on('end', () => {
        const raw = Buffer.concat(ch);
        seen.push({
          url: q.url,
          auth: q.headers.authorization,
          size: raw.length,
          hasModel: raw.includes('whisper-test'),
          lang: /name="language"\r\n\r\n(\w+)/.exec(raw.toString('latin1'))?.[1],
        });
        const n = seen.length;
        if (n === 99) {
          res.writeHead(500);
          return res.end('boom');
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            text: 'x',
            segments: [
              { start: 0.5, end: 1.5, text: ' Welcome   to class ' + n },
              { start: 2, end: 2, text: 'zero length' },
              { start: 2.5, end: 3, text: '   ' },
            ],
          }),
        );
      });
    })
    .listen(0);
  await new Promise(o => asr.on('listening', o));
  Object.assign(process.env, {
    LC_ASR_URL: 'http://127.0.0.1:' + asr.address().port,
    LC_ASR_KEY: 'k1',
    LC_ASR_MODEL: 'whisper-test',
    LC_ASR_CHUNK_SEC: '3',
  });
  ok((await P(G(rec.id), {}, st1.token)).s === 403, 'B10-024 a student cannot start it');
  ok((await P(G(rec2.id), {})).s === 422, 'B10-024 a recording without sound is refused');
  ok((await P(G('nope'), {})).s === 404, 'B10-024 unknown recording is 404');
  const g = await P(G(rec.id), { lang: 'sw' });
  ok(
    g.s === 200 && g.j.chunks === 3 && g.j.cues === 3 && g.j.status === 'machine_draft',
    'B10-024 7 s of audio cut at 3 s gives 3 requests and 3 cues: ' + JSON.stringify(g.j),
  );
  ok(
    seen.length === 3 &&
      seen.every(
        x => x.url === '/v1/audio/transcriptions' && x.auth === 'Bearer k1' && x.hasModel && x.lang === 'sw',
      ),
    'B10-024 each request carries the key, model and language',
  );
  const cap = ctx.db.t('captions').find(c => c.recordingId === rec.id && c.lang === 'sw');
  const starts = cap.cues.map(c => c.start);
  ok(
    cap &&
      cap.status === 'machine_draft' &&
      cap.machine === true &&
      cap.cues[0].text === 'Welcome to class 1' &&
      starts[0] === 0.5 &&
      Math.abs(starts[1] - 3.5) < 0.3 &&
      Math.abs(starts[2] - 6.5) < 0.4 &&
      cap.cues.every(c => c.end > c.start),
    "B10-024 cue times are shifted by each piece's start; empty and zero-length cues dropped: " +
      starts.join(','),
  );
  const g2 = await P(G(rec.id), { lang: 'sw' });
  ok(
    g2.j.version === 2 &&
      ctx.db.t('captions').where(c => c.recordingId === rec.id && c.lang === 'sw').length === 1,
    'B10-024 running again replaces the track as a new version',
  );
  ok(
    JSON.stringify(segmentsToCues([{ start: 1, end: 2, text: 'a\n b' }], 10)) ===
      '[{"start":11,"end":12,"text":"a b"}]',
    'B10-024 offset helper',
  );
  asr.close();
  process.env.LC_ASR_URL = 'http://127.0.0.1:1';
  ok(
    (await P(G(rec.id), { lang: 'en' })).s === 502,
    'B10-024 an unreachable recognition service is a 502, not a crash',
  );
  ok(
    ctx.db.t('captions').find(c => c.recordingId === rec.id && c.lang === 'sw').version === 2,
    'B10-024 a failed run leaves the existing track alone',
  );
  for (const k of ['LC_ASR_URL', 'LC_ASR_KEY', 'LC_ASR_MODEL', 'LC_ASR_CHUNK_SEC']) delete process.env[k];
}
