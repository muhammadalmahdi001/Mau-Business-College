// B8-110: the shape (field names and types) of what the portal returns compared with the shape accepted earlier.
import { multi, sget, act } from '../../../lib/b8.js';
export const shape = o => {
  const s = {};
  for (const [k, v] of Object.entries(o || {}))
    s[k] = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  return s;
};
export const compare = (base, cur) => {
  const rows = [];
  for (const k of Object.keys(base))
    if (!(k in cur)) rows.push({ field: k, change: 'removed', was: base[k], now: '—' });
    else if (base[k] !== cur[k]) rows.push({ field: k, change: 'type changed', was: base[k], now: cur[k] });
  for (const k of Object.keys(cur))
    if (!(k in base)) rows.push({ field: k, change: 'added', was: '—', now: cur[k] });
  return rows;
};
export default multi({
  id: 'portal-payload-drift',
  code: 'B8-110',
  group: 'ops8',
  order: 1712,
  who: ['admin'],
  name: 'Portal payload drift: did the portal change what it sends?',
  summary:
    'Takes a sample record from the portal’s directory, cohort and profile calls, reduces each to field names and types, and compares with the baseline an admin last accepted. Removed fields and changed types (which break code) and added fields (usually harmless) are listed separately per call. “Accept current shape” stores the new baseline and is ledgered.',
  actions: [
    sget(
      'Drift',
      '/api/v1/b8/ops/portal-drift',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'call', label: 'Call' },
          { key: 'field', label: 'Field' },
          { key: 'change', label: 'Change' },
          { key: 'was', label: 'Was' },
          { key: 'now', label: 'Now' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'accept',
      'Accept current shape',
      'POST',
      '/api/v1/b8/ops/portal-drift/accept',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [] },
    ),
  ],
  routes(ctx) {
    const KV = () => ctx.db.t('kv');
    const sample = async () => {
      const cid = ctx.portal.cohortIds()[0];
      const d = await ctx.portal.directory();
      const first = d[0];
      return {
        directory: shape(first),
        cohort: shape(await ctx.portal.cohort(cid)),
        profile: shape(first ? await ctx.portal.profile(first.externalId) : {}),
      };
    };
    ctx.route('GET', '/api/v1/b8/ops/portal-drift', { need: 'admin' }, async () => {
      const cur = await sample(),
        base = KV().get('b8:portalshape')?.v;
      if (!base)
        return { rows: [], summary: 'No baseline yet: accept the current shape first.', shapes: cur };
      const rows = Object.keys(cur).flatMap(call =>
        compare(base[call] || {}, cur[call]).map(x => ({ call, ...x })),
      );
      return { rows, summary: `${rows.length} difference(s) from the baseline.` };
    });
    ctx.route('POST', '/api/v1/b8/ops/portal-drift/accept', { need: 'admin' }, async r => {
      const cur = await sample();
      if (KV().get('b8:portalshape')) KV().update('b8:portalshape', { v: cur });
      else KV().insert({ id: 'b8:portalshape', v: cur });
      ctx.log.audit(r, 'b8.portal_shape_accepted', { calls: Object.keys(cur) });
      return { result: { accepted: Object.keys(cur) } };
    });
  },
});
