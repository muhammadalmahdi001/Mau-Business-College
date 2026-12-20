// B6-018: every CSV or text export carries a trailer naming who exported it, when and a fingerprint; the fingerprint can be traced back from a leaked file.
import { svc, get, tbl, hmac, secretOf } from '../../../lib/b6.js';
export default svc({
  id: 'export-watermark',
  code: 'B6-018',
  group: 'storage6',
  order: 617,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Export watermark: traceable fingerprint on CSV and text exports',
  closes: {
    'LC-264': ['P', 'Text and CSV exports carry a traceable trailer; downloaded recordings are not marked'],
  },
  limit:
    'CSV files are traceable by the response header only unless the CSV trailer is switched on (PUT /api/v1/b3/auto/… is not used; edit setting “export-watermark”). Applies to text exports only. Downloaded recordings and other binary files are not watermarked (that needs re-encoding). A person can delete the last line of a text file.',
  summary:
    'Every CSV or plain-text response from a route whose path contains export, csv or report carries an “x-export-fingerprint” header. Plain-text files also get a trailer line “# exported-by … fingerprint …”. CSV files get the trailer only when “csvTrailer” is switched on (default off, because a comment row breaks strict CSV imports such as the portal’s). The fingerprint (HMAC of person, path and time) is stored, so a leaked file can be traced.',
  actions: [
    get(
      'Recent exports',
      '/api/v1/b6/exports/recent',
      tbl('rows', 'ts|When|time', 'who|Who', 'path|Path', 'fp|Fingerprint'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b6_exports');
    const wcfg = ctx.kit.cfg('export-watermark', { csvTrailer: false });
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      const raw = out?.__raw;
      if (!raw || r.method !== 'GET' || !r.user || !/(export|csv|report)/i.test(r.path)) return out;
      const ct = String(raw.headers?.['content-type'] || raw.headers?.['Content-Type'] || '');
      if (!/(text\/csv|text\/plain)/.test(ct) || !(typeof raw.body === 'string' || Buffer.isBuffer(raw.body)))
        return out;
      const ts = Date.now();
      const fp = hmac(secretOf(ctx), `${r.user.id}|${r.path}|${ts}`).slice(0, 16);
      const txt = Buffer.isBuffer(raw.body) ? raw.body.toString('utf8') : raw.body;
      const isCsv = /text\/csv/.test(ct);
      try {
        raw.headers['x-export-fingerprint'] = fp;
      } catch {}
      if (!isCsv || wcfg.get().csvTrailer)
        raw.body =
          txt.replace(/\n*$/, '\n') +
          `# exported-by=${r.user.externalId || r.user.id} at=${new Date(ts).toISOString()} fingerprint=${fp}\n`;
      T().insert({ ts, userId: r.user.id, path: r.path, fp });
      return out;
    });
    ctx.route('GET', '/api/v1/b6/exports/recent', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      rows: T()
        .all()
        .slice(-100)
        .reverse()
        .map(x => ({ ts: x.ts, who: ctx.kit.userName(x.userId), path: x.path, fp: x.fp })),
    }));
    ctx.route('GET', '/api/v1/b6/exports/trace', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { fingerprint: 'str:8..32' });
      const x = T().find(e => e.fp === b.fingerprint);
      if (!x) throw new ctx.HttpError(404, 'fingerprint_unknown');
      return { exportedBy: ctx.kit.userName(x.userId), userId: x.userId, path: x.path, at: x.ts };
    });
  },
});
