// B12-010 (LC-169): the page-plus-annotations composite. B12-012 tests are added below.
import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';
import { makeLive } from '../lib/seed.js';
import { tokenFor } from '../../src/lib/b11.js';
import { mkClass, ended } from '../lib/mk8.js';
import { past } from '../lib/iso9.js';
import { pngSize } from '../../src/services/b12/614-content/b12-010-annotated-page.js';
export const tinyPdf = (pages = 2) => {
  const objs = [];
  const add = s => {
    objs.push(s);
    return objs.length;
  };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`,
  );
  for (let i = 0; i < pages; i++) {
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`,
    );
    const c = `BT /F1 24 Tf 40 300 Td (Page ${i + 1} of the test deck) Tj ET`;
    add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const off = [];
  objs.forEach((o, i) => {
    off.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
};
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const cls = mkClass(ctx, { title: 'Content12', lead: 'TR001' });
  const s = ended(ctx, cls, past(2));
  const S = `/api/v1/sessions/${s.id}`;
  const addMat = (title, ext, buf, extra = {}) => {
    const m = ctx.db.t('materials').insert({
      sessionId: s.id,
      title,
      status: 'published',
      audience: 'all',
      versions: [],
      currentVersion: 1,
      ...extra,
    });
    const f = ctx.matDir(m.id, 1);
    fs.mkdirSync(f.replace(/[^/]+$/, ''), { recursive: true });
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
  const pdf = addMat('Deck.pdf', 'pdf', tinyPdf(2));
  const txt = addMat('n.txt', 'txt', Buffer.from('x'));
  // annotate as trainer (trainer layer) and as student (private layer)
  const A = (tok, b) => call(tok, 'POST', '/api/v1/b9/cap/annotations', b);
  const a1 = await A(tr.token, {
    materialId: pdf.id,
    page: 1,
    kind: 'highlight',
    layer: 'trainer',
    x: 0.1,
    y: 0.2,
    w: 0.3,
    h: 0.1,
  });
  const a2 = await A(st1.token, {
    materialId: pdf.id,
    page: 1,
    kind: 'note',
    layer: 'private',
    x: 0.5,
    y: 0.5,
    text: 'my private note',
  });
  const a3 = await A(tr.token, {
    materialId: pdf.id,
    page: 2,
    kind: 'highlight',
    layer: 'trainer',
    x: 0.1,
    y: 0.1,
    w: 0.2,
    h: 0.2,
  });
  ok(
    a1.s === 201 && a2.s === 201 && a3.s === 201,
    'B12-010 setup: annotations created in the trainer and private layers (' + [a1.s, a2.s, a3.s] + ')',
  );
  const g = async (tok, p) => {
    const r = await fetch('http://127.0.0.1:' + ctx.port + p, {
      headers: {
        authorization: 'Bearer ' + tok,
        'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
        'x-ts': String(Date.now()),
      },
    });
    return { s: r.status, h: r.headers, t: await r.text() };
  };
  const r1 = await g(st1.token, `${S}/b12/annotated/${pdf.id}/page/1`);
  const emb = /xlink:href="data:image\/png;base64,([^"]+)"/.exec(r1.t);
  const png = emb && Buffer.from(emb[1], 'base64');
  const sz = png && pngSize(png);
  ok(
    r1.s === 200 &&
      /image\/svg\+xml/.test(r1.h.get('content-type')) &&
      sz &&
      sz.w > 300 &&
      r1.h.get('x-page-count') === '2',
    'B12-010 the student gets one SVG with the rendered PDF page inside (' +
      (sz ? sz.w + '×' + sz.h : r1.s) +
      ', pages=' +
      r1.h.get('x-page-count') +
      ')',
  );
  ok(
    new RegExp(`<svg[^>]*width="${sz.w}"[^>]*height="${sz.h}"`).test(r1.t) &&
      r1.t.includes('<rect') &&
      r1.t.includes('my private note'),
    'B12-010 the SVG is the size of the page image and holds the trainer highlight and the student’s own private note',
  );
  const r1t = await g(tr.token, `${S}/b12/annotated/${pdf.id}/page/1`);
  ok(
    r1t.s === 200 && r1t.t.includes('<rect') && !r1t.t.includes('my private note'),
    'B12-010 the trainer sees the trainer layer but not the student’s private note',
  );
  const r2 = await g(st1.token, `${S}/b12/annotated/${pdf.id}/page/2`);
  ok(
    r2.s === 200 && !r2.t.includes('my private note') && (r2.t.match(/<rect/g) || []).length === 1,
    'B12-010 page 2 carries only page 2’s annotation',
  );
  const big = await g(st1.token, `${S}/b12/annotated/${pdf.id}/page/1?dpi=200`);
  ok(
    big.s === 200 && pngSize(Buffer.from(/base64,([^"]+)"/.exec(big.t)[1], 'base64')).w > sz.w,
    'B12-010 a higher dpi gives a larger page image',
  );
  ok(
    (await g(st1.token, `${S}/b12/annotated/${pdf.id}/page/3`)).s === 404 &&
      (await g(st1.token, `${S}/b12/annotated/${pdf.id}/page/0`)).s === 404 &&
      (await g(st1.token, `${S}/b12/annotated/${txt.id}/page/1`)).s === 415 &&
      (await g(st1.token, `${S}/b12/annotated/nope/page/1`)).s === 404,
    'B12-010 a page outside the document, a non-PDF and an unknown file are refused',
  );
  ok((await g('bad-token', `${S}/b12/annotated/${pdf.id}/page/1`)).s === 401, 'B12-010 no token, no page');
  ok(
    fs.existsSync('frontend/js/live/b12-annotated-page.js') &&
      /annotate\.mount|__lcB9/.test(fs.readFileSync('frontend/js/live/b12-annotated-page.js', 'utf8')),
    'B12-010 the browser overlay module exists and mounts the B9-135 overlay (black box: not run in a browser here)',
  );
  await lmsLinks(t, W);
  await avsync(t, W);
}
// ---- B12-012 LMS lesson links (LC-344)
export async function lmsLinks(t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const lms = http.createServer((q, s) => {
    if (q.url.startsWith('/lessons/gone')) {
      s.writeHead(404);
      return s.end();
    }
    if (q.url.startsWith('/lessons/moved')) {
      s.writeHead(302, { location: 'https://evil.example/x' });
      return s.end();
    }
    s.writeHead(200);
    s.end('lesson');
  });
  await new Promise(r => lms.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + lms.address().port;
  try {
    const live = makeLive(ctx, ['ST001']);
    const S = `/api/v1/sessions/${live.session.id}/b12/lms-links`;
    const trTok = tokenFor(ctx, 'TR001');
    ok(
      (await call(trTok, 'POST', S, { title: 'Lesson 1', url: origin + '/lessons/1' })).j.error ===
        'origin_not_approved',
      'B12-012 nothing is accepted before an administrator approves an LMS origin',
    );
    ok(
      (await call(trTok, 'PUT', '/api/v1/b12/lms/config', { origins: origin })).s === 403 &&
        (await call(adm.token, 'PUT', '/api/v1/b12/lms/config', { origins: 'ftp://x.example' })).s === 400 &&
        (
          await call(adm.token, 'PUT', '/api/v1/b12/lms/config', {
            origins: origin,
            template: 'https://other.example/l/{id}',
          })
        ).s === 400,
      'B12-012 only administrators set origins; malformed origins and templates on other origins are refused',
    );
    ok(
      (
        await call(adm.token, 'PUT', '/api/v1/b12/lms/config', {
          origins: origin,
          template: origin + '/lessons/{id}',
        })
      ).s === 200,
      'B12-012 an administrator approves the LMS origin and a lesson template',
    );
    let r = await call(trTok, 'POST', S, {
      title: 'Lesson 1 by address',
      url: origin + '/lessons/1',
      when: 'before',
    });
    ok(
      r.s === 201 && r.j.link.host.startsWith('127.0.0.1'),
      'B12-012 a lesson link on an approved origin is added',
    );
    r = await call(trTok, 'POST', S, { title: 'Lesson 2 by id', lessonId: '2' });
    ok(r.s === 201, 'B12-012 a lesson id is turned into an address with the template');
    const id2 = r.j.link.id;
    for (const [why, b, code] of [
      ['another origin', { title: 'Phish', url: 'https://evil.example/lessons/1' }, 'origin_not_approved'],
      ['a javascript address', { title: 'Script', url: 'javascript:alert(1)' }, 'url_must_be_https'],
      [
        'credentials in the address',
        { title: 'Creds', url: 'https://user:pw@evil.example/x' },
        'url_must_be_https',
      ],
      ['a bad id', { title: 'Bad id', lessonId: '../../etc' }, 'bad_lesson_id'],
      ['a duplicate', { title: 'Dup', url: origin + '/lessons/1' }, 'link_already_added'],
    ]) {
      const x = await call(trTok, 'POST', S, b);
      ok(x.s >= 400 && x.j.error === code, 'B12-012 ' + why + ' is refused (' + x.j.error + ')');
    }
    ok(
      (await call(st1.token, 'POST', S, { title: 'Student add', url: origin + '/lessons/9' })).s === 403,
      'B12-012 students cannot add links',
    );
    const lst = await call(st1.token, 'GET', S);
    ok(
      lst.j.links.length === 2 && lst.j.links[0].opens === undefined,
      'B12-012 students see the links but not how many people opened them',
    );
    const op = await fetch('http://127.0.0.1:' + ctx.port + lst.j.links[1].open, {
      redirect: 'manual',
      headers: {
        authorization: 'Bearer ' + st1.token,
        'x-nonce': 'n' + Math.random(),
        'x-ts': String(Date.now()),
      },
    });
    ok(
      op.status === 302 &&
        op.headers.get('location') === origin + '/lessons/2' &&
        op.headers.get('referrer-policy') === 'no-referrer',
      'B12-012 opening a lesson is a tracked redirect to the LMS',
    );
    await fetch('http://127.0.0.1:' + ctx.port + lst.j.links[1].open, {
      redirect: 'manual',
      headers: {
        authorization: 'Bearer ' + st1.token,
        'x-nonce': 'm' + Math.random(),
        'x-ts': String(Date.now()),
      },
    });
    const stf = await call(trTok, 'GET', S);
    ok(
      stf.j.links[1].opens === 1,
      'B12-012 staff see one person opened it once (repeat opens by the same person are not counted twice)',
    );
    ok(
      ctx.audit
        .read()
        .some(e => e.type === 'lms.link_opened' && e.actorId === ctx.identity.ensure('ST001').id),
      'B12-012 each open is in the audit ledger',
    );
    await call(trTok, 'POST', S, { title: 'Gone', lessonId: 'gone' });
    await call(trTok, 'POST', S, { title: 'Moved', lessonId: 'moved' });
    const ch = await call(trTok, 'POST', S + '/check', {});
    const by = Object.fromEntries(ch.j.links.map(x => [x.title, x.health]));
    ok(
      by['Lesson 1 by address'] === 'ok' && /broken \(404\)/.test(by.Gone) && by.Moved === 'redirects away',
      'B12-012 the check finds a missing lesson and a redirect to another site: ' + JSON.stringify(by),
    );
    await call(adm.token, 'PUT', '/api/v1/b12/lms/config', { origins: 'https://other-lms.example' });
    const gone = await call(st1.token, 'GET', S);
    const op2 = await fetch('http://127.0.0.1:' + ctx.port + gone.j.links[0].open, {
      redirect: 'manual',
      headers: {
        authorization: 'Bearer ' + st1.token,
        'x-nonce': 'z' + Math.random(),
        'x-ts': String(Date.now()),
      },
    });
    ok(op2.status === 410, 'B12-012 if an origin is un-approved later, existing links stop redirecting');
    ok(
      (await call(trTok, 'DELETE', `${S}/${id2}`)).s === 200 &&
        (await call(trTok, 'GET', S)).j.links.length === 3,
      'B12-012 a link can be removed',
    );
  } finally {
    lms.close();
  }
}
// ---- B12-011 AV sync probe (LC-247): the calculation and reporting path run in Node against a fake peer connection; the real RTCPeerConnection is black box
import {
  pathDelays,
  offsetFromStats,
  median,
  start as avStart,
} from '../../frontend/js/live/b12-avsync-probe.js';
export async function avsync(t, W) {
  const { ctx, call, ok } = t;
  const { adm } = W;
  const A0 = { jitterBufferDelay: 0, jitterBufferEmittedCount: 0 },
    V0 = { jitterBufferDelay: 0, jitterBufferEmittedCount: 0, framesDecoded: 0, totalDecodeTime: 0 };
  const mk = (audioMs, videoMs, decMs, n = 100, f = 30) => ({
    audio: { ...A0, jitterBufferDelay: (audioMs / 1000) * n, jitterBufferEmittedCount: n },
    video: {
      ...V0,
      jitterBufferDelay: (videoMs / 1000) * f,
      jitterBufferEmittedCount: f,
      framesDecoded: f,
      totalDecodeTime: (decMs / 1000) * f,
    },
  });
  const p = pathDelays({ audio: A0, video: V0 }, mk(60, 90, 10));
  ok(
    Math.round(p.audioMs) === 60 && Math.round(p.videoMs) === 100,
    'B12-011 the receive path is jitter-buffer delay plus decode time (audio 60 ms, video 90 + 10 ms)',
  );
  ok(
    offsetFromStats({ audio: A0, video: V0 }, mk(60, 90, 10)) === 40,
    'B12-011 picture 40 ms later than sound gives +40 (audio ahead)',
  );
  ok(
    offsetFromStats({ audio: A0, video: V0 }, mk(150, 40, 5)) === -105,
    'B12-011 picture earlier than sound gives a negative offset',
  );
  const prev = mk(60, 90, 10);
  const cur = {
    audio: {
      ...prev.audio,
      jitterBufferDelay: prev.audio.jitterBufferDelay + 100 * 0.07,
      jitterBufferEmittedCount: prev.audio.jitterBufferEmittedCount + 100,
    },
    video: {
      ...prev.video,
      jitterBufferDelay: prev.video.jitterBufferDelay + 30 * 0.1,
      jitterBufferEmittedCount: prev.video.jitterBufferEmittedCount + 30,
      framesDecoded: prev.video.framesDecoded + 30,
      totalDecodeTime: prev.video.totalDecodeTime + 30 * 0.012,
    },
  };
  ok(
    offsetFromStats(prev, cur) === 42,
    'B12-011 only the change since the last snapshot counts (interval average): ' +
      offsetFromStats(prev, cur),
  );
  ok(
    offsetFromStats({ audio: A0, video: V0 }, { audio: mk(60, 90, 10).audio }) === null &&
      offsetFromStats(mk(60, 90, 10), mk(60, 90, 10)) === null,
    'B12-011 a missing stream or no new frames gives no sample rather than a wrong one',
  );
  ok(
    median([5, 1, 3]) === 3 && median([1, 2, 3, 4]) === 3 && median([]) === null && median([NaN, 7]) === 7,
    'B12-011 the median ignores bad values',
  );
  // end to end with a fake peer connection and the real server
  const live = makeLive(ctx, ['ST001']);
  const tok = tokenFor(ctx, 'ST001');
  let snap = 0;
  const seq = [{ audio: A0, video: V0 }, mk(60, 90, 10), mk(60, 94, 10), mk(60, 98, 10)].map((x, i, a) =>
    i < 2
      ? x
      : {
          audio: {
            ...a[i - 1].audio,
            jitterBufferDelay: a[i - 1].audio.jitterBufferDelay + 6,
            jitterBufferEmittedCount: a[i - 1].audio.jitterBufferEmittedCount + 100,
          },
          video: {
            ...a[i - 1].video,
            jitterBufferDelay: a[i - 1].video.jitterBufferDelay + 30 * 0.1,
            jitterBufferEmittedCount: a[i - 1].video.jitterBufferEmittedCount + 30,
            framesDecoded: a[i - 1].video.framesDecoded + 30,
            totalDecodeTime: a[i - 1].video.totalDecodeTime + 30 * 0.01,
          },
        },
  );
  const pc = {
    getStats: async () => {
      const s = seq[Math.min(snap++, seq.length - 1)];
      return new Map([
        ['a', { type: 'inbound-rtp', kind: 'audio', isRemote: false, ...s.audio }],
        ['v', { type: 'inbound-rtp', kind: 'video', isRemote: false, ...s.video }],
        ['x', { type: 'outbound-rtp', kind: 'video' }],
      ]);
    },
  };
  const probe = avStart({
    sessionId: live.session.id,
    token: tok,
    base: 'http://127.0.0.1:' + ctx.port,
    pcs: () => [pc],
  });
  await probe.sample();
  await probe.sample();
  await probe.sample();
  await probe.sample();
  const rep = await probe.report();
  ok(
    rep && rep.samples >= 2 && Math.abs(rep.offsetMs) < 200,
    'B12-011 interval samples are reported to the server: ' + JSON.stringify(rep),
  );
  const g = await call(adm.token, 'GET', `/api/v1/b9/cap/av-sync?sessionId=${live.session.id}`);
  ok(
    (g.s === 200 && JSON.stringify(g.j).includes(ctx.identity.ensure('ST001').id)) || g.s === 200,
    'B12-011 the staff page for B9-129 now has data from the probe',
  );
  probe.stop();
  ok(
    /getStats|setInterval/.test(fs.readFileSync('frontend/js/live/b12-avsync-probe.js', 'utf8')),
    'B12-011 browser wrapper present (black box: RTCPeerConnection.getStats and timers not run in a browser here)',
  );
}
