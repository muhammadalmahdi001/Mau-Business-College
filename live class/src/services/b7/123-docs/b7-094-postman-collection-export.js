// B7-094: the live route table written as a Postman collection (v2.1) so the portal team can try every endpoint.
import { svc, get } from '../../../lib/b7.js';
export default svc({
  id: 'postman-collection-export',
  code: 'B7-094',
  closes: { 'LC-512': ['P', 'Machine-readable Postman import generated from the route table'] },
  group: 'docs7',
  order: 970,
  who: ['admin', 'trainer'],
  name: 'Postman collection export: every live route as a ready-to-import collection',
  summary:
    'Builds a Postman v2.1 collection from the running route table: one folder per top-level area, bearer-token authorisation using the {{token}} variable, {{baseUrl}} as host, path parameters as Postman variables (:sid becomes :sid), public routes marked without auth. Always matches the code because it is generated, not written.',
  actions: [
    get('Download collection', '/api/v1/b7/docs/postman.json', {
      type: 'download',
      file: 'measur-live-class.postman_collection.json',
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/docs/postman.json', { need: 'any', roles: ['admin', 'trainer'] }, () => {
      const folders = new Map();
      for (const rt of ctx.routeTable) {
        const parts = rt.p.split('/').filter(Boolean);
        const area =
          parts
            .slice(2, 4)
            .filter(x => !x.startsWith(':'))
            .join('/') || 'misc';
        const item = {
          name: `${rt.method} ${rt.p}`,
          request: {
            method: rt.method,
            header: [
              { key: 'content-type', value: 'application/json' },
              { key: 'x-nonce', value: '{{$guid}}' },
              { key: 'x-ts', value: '{{$timestamp}}' },
            ],
            ...(rt.opts.public ? { auth: { type: 'noauth' } } : {}),
            url: {
              raw: '{{baseUrl}}' + rt.p,
              host: ['{{baseUrl}}'],
              path: parts,
              variable: parts.filter(x => x.startsWith(':')).map(x => ({ key: x.slice(1), value: '' })),
            },
            description: `Requires: ${rt.opts.public ? 'nothing (public)' : rt.opts.need || 'any signed-in user'}${rt.opts.roles ? ' [' + rt.opts.roles.join(', ') + ']' : ''}`,
          },
        };
        (folders.get(area) || folders.set(area, []).get(area)).push(item);
      }
      const col = {
        info: {
          name: 'MAU Business College Live Class API',
          schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
        },
        auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
        variable: [
          { key: 'baseUrl', value: 'http://localhost:4300' },
          { key: 'token', value: '' },
        ],
        item: [...folders].sort((a, b) => a[0].localeCompare(b[0])).map(([name, item]) => ({ name, item })),
      };
      return {
        __raw: {
          status: 200,
          body: JSON.stringify(col, null, 1),
          headers: {
            'content-type': 'application/json',
            'content-disposition': 'attachment; filename="measur-live-class.postman_collection.json"',
          },
        },
      };
    });
  },
});
