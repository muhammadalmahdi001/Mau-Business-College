// B11-060: the machine-readable API contract is generated from the live route table (OpenAPI 3.1), including request fields read from each route's own validation (LC-512).
import { multi, sget } from '../../../lib/b11.js';
const T = s => {
  const [t, arg] = s.replace(/\?$/, '').split(':');
  const [lo, hi] = (arg || '').split('..');
  const num = v => (v === undefined || v === '' ? undefined : Number(v));
  switch (t) {
    case 'str':
      return {
        type: 'string',
        ...(num(lo) ? { minLength: num(lo) } : {}),
        ...(num(hi) ? { maxLength: num(hi) } : {}),
      };
    case 'int':
      return {
        type: 'integer',
        ...(num(lo) !== undefined ? { minimum: num(lo) } : {}),
        ...(num(hi) !== undefined ? { maximum: num(hi) } : {}),
      };
    case 'num':
      return {
        type: 'number',
        ...(num(lo) !== undefined ? { minimum: num(lo) } : {}),
        ...(num(hi) !== undefined ? { maximum: num(hi) } : {}),
      };
    case 'bool':
      return { type: 'boolean' };
    case 'enum':
      return { type: 'string', enum: (arg || '').split('|') };
    case 'arr':
      return { type: 'array', items: {} };
    case 'obj':
      return { type: 'object' };
    default:
      return {};
  }
};
export function schemaFromSource(fn) {
  const src = Function.prototype.toString.call(fn);
  const m = /ctx\.validate\(\s*r\.body\s*,\s*\{([^}]*)\}\s*\)/.exec(src);
  if (!m) return null;
  const props = {},
    required = [];
  for (const x of m[1].matchAll(/([A-Za-z_]\w*)\s*:\s*'([^']+)'/g)) {
    props[x[1]] = T(x[2]);
    if (!x[2].endsWith('?')) required.push(x[1]);
  }
  return Object.keys(props).length
    ? { type: 'object', properties: props, ...(required.length ? { required } : {}) }
    : null;
}
export function buildOpenApi(
  routeTable,
  { title = 'MAU Business College Live Class API', version = '1', server = '' } = {},
) {
  const paths = {};
  for (const rt of routeTable) {
    if (!rt.p.startsWith('/api/')) continue;
    const p = rt.p.replace(/:([A-Za-z]+)/g, '{$1}');
    const op = {
      operationId: (rt.method.toLowerCase() + '_' + p.replace(/[^A-Za-z0-9]+/g, '_')).replace(/_+$/, ''),
      tags: [p.split('/')[3] || 'root'],
      parameters: rt.keys.map(k => ({ name: k, in: 'path', required: true, schema: { type: 'string' } })),
      responses: {
        200: { description: 'OK' },
        400: { description: 'Validation failed' },
        401: { description: 'Not signed in' },
        403: { description: 'Not allowed' },
      },
      'x-need': rt.opts.public
        ? 'public'
        : (rt.opts.need || 'any') + (rt.opts.roles ? ':' + rt.opts.roles.join(',') : ''),
    };
    if (!rt.opts.public) op.security = [{ bearer: [] }];
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(rt.method)) {
      const sch = schemaFromSource(rt.handler);
      if (sch)
        op.requestBody = { required: !!sch.required, content: { 'application/json': { schema: sch } } };
      else if (rt.opts.raw)
        op.requestBody = {
          content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
        };
    }
    (paths[p] ??= {})[rt.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.1.0',
    info: { title, version },
    servers: server ? [{ url: server }] : [],
    paths,
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  };
}
export default multi({
  id: 'openapi-schema-contract',
  code: 'B11-060',
  group: 'secure11',
  order: 4160,
  who: ['admin', 'trainer', 'student'],
  st: 'B',
  closes: {
    'LC-512': [
      'B',
      'A generated OpenAPI 3.1 document of every route (parameters, security, request fields read from each route’s own validation) is served at /api/v1/openapi.json',
    ],
  },
  name: 'Generated OpenAPI 3.1 contract from the live route table',
  summary:
    'Reads the server’s own route table and the validation each route runs on its request body, and publishes a complete OpenAPI 3.1 document. It cannot drift from the code because it is built from it every time.',
  actions: [
    sget(
      'Contract summary',
      '/api/v1/b11/openapi/summary',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/openapi.json', { public: true }, () =>
      buildOpenApi(ctx.routeTable, { version: String(ctx.cfg.policyVersion || '1'), server: '' }),
    );
    ctx.route('GET', '/api/v1/b11/openapi/summary', { need: 'admin' }, () => {
      const d = buildOpenApi(ctx.routeTable);
      const ops = Object.values(d.paths).flatMap(p => Object.values(p));
      return {
        result: {
          paths: Object.keys(d.paths).length,
          operations: ops.length,
          withRequestSchema: ops.filter(o => o.requestBody?.content?.['application/json']).length,
          publicOperations: ops.filter(o => o['x-need'] === 'public').length,
        },
      };
    });
  },
});
