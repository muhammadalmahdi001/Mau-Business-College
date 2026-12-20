// B6-072: every response states the API version; routes marked deprecated carry Deprecation and Sunset headers; a client asking for an unsupported version gets 406 with the supported list.
import { svc, act, get, kv, F, tbl } from '../../../lib/b6.js';
const SUPPORTED = ['1'];
export default svc({
  id: 'api-version-policy',
  code: 'B6-072',
  group: 'portal6',
  order: 720,
  who: ['admin'],
  name: 'API version policy: version header, deprecation and sunset headers',
  closes: { 'LC-018': ['B', 'Versioned API with negotiation and published deprecation dates'] },
  summary:
    'Responses carry “x-api-version: 1”. A request with “x-api-version: 2” is refused 406. An admin can mark a path prefix deprecated with a sunset date; its responses then carry “Deprecation: true” and “Sunset: <date>” so the portal can plan the change.',
  actions: [
    act('deprecate', 'Mark path deprecated', 'POST', '/api/v1/b6/portal/deprecations', kv(), {
      fields: [
        F.text('prefix', 'Path prefix', { optional: false }),
        F.text('sunset', 'Sunset date (YYYY-MM-DD)', { optional: false }),
        F.text('replacement', 'Replacement path'),
      ],
    }),
    get(
      'Deprecations',
      '/api/v1/b6/portal/deprecations',
      tbl('rows', 'prefix|Prefix', 'sunset|Sunset', 'replacement|Use instead'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('api-deprecations', { list: [] });
    ctx.hooks.around.push(async (r, rt, next) => {
      const want = r.headers['x-api-version'];
      if (want && !SUPPORTED.includes(String(want)))
        throw new ctx.HttpError(406, 'unsupported_api_version', { supported: SUPPORTED });
      const out = await next();
      try {
        r.res?.setHeader?.('x-api-version', SUPPORTED[0]);
        const d = cfg.get().list.find(x => r.path.startsWith(x.prefix));
        if (d) {
          r.res?.setHeader?.('Deprecation', 'true');
          r.res?.setHeader?.('Sunset', new Date(d.sunset + 'T00:00:00Z').toUTCString());
          if (d.replacement) r.res?.setHeader?.('Link', `<${d.replacement}>; rel="successor-version"`);
        }
      } catch {}
      return out;
    });
    ctx.route('POST', '/api/v1/b6/portal/deprecations', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        prefix: 'str:5..120',
        sunset: 'str:10..10',
        replacement: 'str:0..120?',
      });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.sunset) || Date.parse(b.sunset) < Date.now())
        throw new ctx.HttpError(400, 'sunset_must_be_a_future_date');
      if (!b.prefix.startsWith('/api/')) throw new ctx.HttpError(400, 'prefix_must_start_with_/api/');
      const l = cfg
        .get()
        .list.filter(x => x.prefix !== b.prefix)
        .concat([b]);
      cfg.set({ list: l });
      ctx.log.audit(r, 'b6.api.deprecated', b);
      return { count: l.length };
    });
    ctx.route('GET', '/api/v1/b6/portal/deprecations', { need: 'admin' }, () => ({
      rows: cfg.get().list,
      supported: SUPPORTED,
    }));
  },
});
