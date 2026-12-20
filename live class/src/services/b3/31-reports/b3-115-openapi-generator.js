// B3-115: generates an OpenAPI 3.0 document from the server's real route table (method, path, auth, status) so integrators see the API as it actually is.
export default {
  id: 'openapi-generator',
  order: 171.2,
  group: 'reports',
  codes: {
    'B3-115': [
      'P',
      'OpenAPI generator: paths, methods, path parameters and auth flags from the live route table',
      'no request/response schemas: the validators are code, not declarative, so bodies are documented as free-form objects',
    ],
  },
  closes: { 'LC-512': ['P', 'Machine-readable API description (paths only, no schemas)'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'OpenAPI document',
    summary:
      'Built from the route table at the moment you ask, so it cannot drift from the code. Lists paths, methods, path parameters, whether a login is needed and the success status. Request and response bodies are NOT described (the validators are written as code).',
    actions: [
      {
        id: 'dl',
        label: 'Download openapi.json',
        method: 'GET',
        path: '/api/v1/b3/openapi.json',
        fields: [],
        render: { type: 'download', file: 'openapi.json' },
      },
    ],
  },
  init(ctx) {
    const doc = () => {
      const paths = {};
      for (const rt of ctx.routeTable) {
        const p = rt.p.replace(/:([A-Za-z_]+)/g, '{$1}');
        const params = [...rt.p.matchAll(/:([A-Za-z_]+)/g)].map(m => ({
          name: m[1],
          in: 'path',
          required: true,
          schema: { type: 'string' },
        }));
        (paths[p] ||= {})[rt.method.toLowerCase()] = {
          summary: `${rt.method} ${rt.p}`,
          parameters: params,
          ...(rt.opts?.public ? {} : { security: [{ bearer: [] }] }),
          requestBody: ['POST', 'PUT', 'PATCH'].includes(rt.method)
            ? { content: { 'application/json': { schema: { type: 'object' } } } }
            : undefined,
          responses: {
            [String(rt.opts?.status || 200)]: { description: 'Success' },
            400: { description: 'Validation error' },
            401: { description: 'Not signed in' },
            403: { description: 'Not allowed' },
          },
        };
      }
      return {
        openapi: '3.0.3',
        info: {
          title: 'MAU Business College Live Class API',
          version: ctx.cfg.policyVersion || '1',
          description: 'Generated from the live route table. Bodies are undocumented free-form objects.',
        },
        servers: [{ url: '/' }],
        components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
        paths,
      };
    };
    ctx.route('GET', '/api/v1/b3/openapi.json', { need: 'any', roles: ['admin'] }, () => ({
      __raw: {
        body: JSON.stringify(doc(), null, 1),
        headers: {
          'content-type': 'application/json',
          'content-disposition': 'attachment; filename="openapi.json"',
        },
      },
    }));
  },
};
