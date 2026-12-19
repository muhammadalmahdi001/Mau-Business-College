// B7-095: a small JavaScript client for the portal team, generated from the live route table, with one method per route.
import { svc, get } from '../../../lib/b7.js';
const camel = (m, p) =>
  (
    m.toLowerCase() +
    p
      .split('/')
      .filter(x => x && x !== 'api' && x !== 'v1')
      .map(x => x.replace(/^:/, 'By_').replace(/[^a-zA-Z0-9_]+/g, '_'))
      .map(x => x[0].toUpperCase() + x.slice(1))
      .join('')
  ).replace(/_+(\w)/g, (_, c) => c.toUpperCase());
export const generateClient = routes => {
  const seen = new Set();
  const lines = routes.map(rt => {
    let n = camel(rt.method, rt.p),
      k = 2;
    while (seen.has(n)) n = camel(rt.method, rt.p) + k++;
    seen.add(n);
    const params = [...rt.p.matchAll(/:([a-zA-Z]+)/g)].map(m => m[1]);
    const note =
      (rt.opts.public ? 'public' : rt.opts.need || 'signed in') +
      (rt.opts.roles ? ' ' + rt.opts.roles.join('/') : '');
    return `  /** ${rt.method} ${rt.p} (${note}) */\n  ${n}(${params.length ? `{ ${params.join(', ')} }, ` : ''}opts = {}) { return this._call('${rt.method}', \`${rt.p.replace(/:([a-zA-Z]+)/g, '${encodeURIComponent($1)}')}\`, opts); }`;
  });
  return `// Generated from the running MAU Business College Live Class route table. Do not edit by hand.\nexport class LiveClassClient {\n  constructor({ baseUrl, token, fetchImpl = globalThis.fetch }) { this.baseUrl = baseUrl.replace(/\\/$/, ''); this.token = token; this.f = fetchImpl; }\n  async _call(method, path, { query, body, headers } = {}) {\n    const qs = query ? '?' + new URLSearchParams(query).toString() : '';\n    const res = await this.f(this.baseUrl + path + qs, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.token ? { authorization: 'Bearer ' + this.token } : {}), 'x-nonce': Math.random().toString(36).slice(2) + Date.now().toString(36), 'x-ts': String(Date.now()), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });\n    const text = await res.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch {}\n    if (!res.ok) throw Object.assign(new Error(json?.error || 'http_' + res.status), { status: res.status, data: json });\n    return json ?? text;\n  }\n${lines.join('\n')}\n}\n`;
};
export default svc({
  id: 'js-client-generator',
  code: 'B7-095',
  group: 'docs7',
  order: 971,
  who: ['admin', 'trainer'],
  name: 'JavaScript client generator: one method per live route, generated from the code',
  summary:
    'Produces an ES module with a LiveClassClient class: constructor takes the base URL and a token; each route becomes a method named from its verb and path (getSessionsBySidB7Ledger), path parameters are passed in an object, query and body in the options. Replay-protection headers are added automatically. Because it is generated from the route table it cannot drift from the server.',
  actions: [
    get('Download client', '/api/v1/b7/docs/client.mjs', { type: 'download', file: 'live-class-client.mjs' }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/docs/client.mjs', { need: 'any', roles: ['admin', 'trainer'] }, () => ({
      __raw: {
        status: 200,
        body: generateClient(ctx.routeTable),
        headers: {
          'content-type': 'text/javascript; charset=utf-8',
          'content-disposition': 'attachment; filename="live-class-client.mjs"',
        },
      },
    }));
  },
});
