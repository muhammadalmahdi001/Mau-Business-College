// B11-095: API change control: snapshots of the generated contract are compared and a migration guide is written, so a release cannot break integrators unnoticed (LC-530).
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
import { buildOpenApi } from './b11-060-openapi-generator.js';
const opsOf = d => {
  const m = new Map();
  for (const [p, ms] of Object.entries(d.paths || {}))
    for (const [meth, op] of Object.entries(ms)) m.set(meth.toUpperCase() + ' ' + p, op);
  return m;
};
const fieldsOf = op =>
  op?.requestBody?.content?.['application/json']?.schema || { properties: {}, required: [] };
export function diffContracts(a, b) {
  const A = opsOf(a),
    B = opsOf(b);
  const added = [],
    removed = [],
    breaking = [],
    notes = [];
  for (const k of B.keys()) if (!A.has(k)) added.push(k);
  for (const k of A.keys()) if (!B.has(k)) removed.push(k);
  for (const [k, ob] of B) {
    const oa = A.get(k);
    if (!oa) continue;
    const fa = fieldsOf(oa),
      fb = fieldsOf(ob);
    const ra = new Set(fa.required || []),
      rb = new Set(fb.required || []);
    for (const f of rb) if (!ra.has(f)) breaking.push({ op: k, change: `field “${f}” is now required` });
    for (const f of Object.keys(fa.properties || {}))
      if (!(f in (fb.properties || {})))
        breaking.push({ op: k, change: `field “${f}” was removed (it is now ignored)` });
    for (const [f, sb] of Object.entries(fb.properties || {})) {
      const sa = (fa.properties || {})[f];
      if (!sa) {
        if (!rb.has(f)) notes.push({ op: k, change: `new optional field “${f}”` });
        continue;
      }
      if (sa.type !== sb.type)
        breaking.push({ op: k, change: `field “${f}” changed type ${sa.type} → ${sb.type}` });
      if (sb.maxLength !== undefined && (sa.maxLength === undefined || sb.maxLength < sa.maxLength))
        breaking.push({ op: k, change: `field “${f}” is limited to ${sb.maxLength} characters` });
      if (sb.minimum !== undefined && (sa.minimum === undefined || sb.minimum > sa.minimum))
        breaking.push({ op: k, change: `field “${f}” minimum raised to ${sb.minimum}` });
      if (sa.enum && sb.enum)
        for (const v of sa.enum)
          if (!sb.enum.includes(v)) breaking.push({ op: k, change: `value “${v}” of “${f}” was removed` });
    }
    if ((oa['x-need'] || '') !== (ob['x-need'] || ''))
      breaking.push({ op: k, change: `who may call it changed: ${oa['x-need']} → ${ob['x-need']}` });
    if (!!oa.security !== !!ob.security)
      breaking.push({ op: k, change: ob.security ? 'now requires sign-in' : 'no longer requires sign-in' });
  }
  for (const k of removed) breaking.push({ op: k, change: 'the operation was removed' });
  return { added, removed, breaking, notes, safe: breaking.length === 0 };
}
export const guideMarkdown = (d, from, to) =>
  `# API migration guide: ${from} → ${to}\n\n${d.safe ? 'No breaking changes.' : `**${d.breaking.length} breaking change(s)** — update your integration before upgrading.`}\n\n## Breaking changes\n${d.breaking.length ? d.breaking.map(b => `- \`${b.op}\`: ${b.change}`).join('\n') : '- none'}\n\n## New operations (${d.added.length})\n${
    d.added
      .slice(0, 200)
      .map(x => `- \`${x}\``)
      .join('\n') || '- none'
  }\n\n## Other additions\n${
    d.notes
      .slice(0, 200)
      .map(b => `- \`${b.op}\`: ${b.change}`)
      .join('\n') || '- none'
  }\n`;
export default multi({
  id: 'api-change-guide',
  code: 'B11-095',
  group: 'secure11',
  order: 4195,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-530': [
      'B',
      'The generated contract can be snapshotted at each release and two snapshots compared: removed operations, new required fields, removed fields, type, length, range and enum changes and permission changes are listed as breaking, and a migration guide is written in Markdown',
    ],
  },
  name: 'API change control: contract snapshots and migration guide',
  summary:
    'Before a release, the administrator saves a named snapshot of the live API contract. Later, any snapshot (or the current contract) can be compared with another: the result lists what was added and everything that could break an integration (removed or tightened fields, new required fields, changed permissions), and produces the migration guide to send to the college’s portal team.',
  actions: [
    act(
      'snap',
      'Save a contract snapshot',
      'POST',
      '/api/v1/b11/api/snapshots',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'label', label: 'Label (for example 2026.2)' }] },
    ),
    sget(
      'Compare with the last snapshot',
      '/api/v1/b11/api/diff',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:apisnaps';
    const snaps = () => kvGet(ctx, KEY, {});
    const cur = () => buildOpenApi(ctx.routeTable);
    ctx.route('POST', '/api/v1/b11/api/snapshots', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { label: 'str:1..30' });
      if (!/^[A-Za-z0-9._-]+$/.test(b.label)) throw new ctx.HttpError(400, 'bad_label');
      const all = snaps();
      if (all[b.label]) throw new ctx.HttpError(409, 'label_exists');
      if (Object.keys(all).length >= 20) throw new ctx.HttpError(409, 'too_many_snapshots');
      all[b.label] = { at: Date.now(), doc: cur() };
      kvSet(ctx, KEY, all);
      ctx.log.audit(r, 'api.snapshot', { label: b.label });
      return { result: { label: b.label, operations: Object.keys(all[b.label].doc.paths).length } };
    });
    ctx.route('GET', '/api/v1/b11/api/snapshots', { need: 'admin' }, () => ({
      result: {
        snapshots: Object.entries(snaps()).map(([l, v]) => ({
          label: l,
          at: v.at,
          paths: Object.keys(v.doc.paths).length,
        })),
      },
    }));
    ctx.route('GET', '/api/v1/b11/api/diff', { need: 'admin' }, r => {
      const all = snaps();
      const from = r.query.from || Object.keys(all).sort((a, b) => all[b].at - all[a].at)[0];
      if (!from || !all[from])
        throw new ctx.HttpError(404, 'no_snapshot', { message: 'Save a snapshot first.' });
      const to = r.query.to;
      const target = to && to !== 'current' ? all[to]?.doc : cur();
      if (!target) throw new ctx.HttpError(404, 'snapshot_not_found');
      const d = diffContracts(all[from].doc, target);
      const out = {
        from,
        to: to || 'current',
        ...d,
        addedCount: d.added.length,
        removedCount: d.removed.length,
      };
      if (r.query.format === 'markdown')
        return { result: { markdown: guideMarkdown(d, from, to || 'current') } };
      return { result: out };
    });
  },
});
