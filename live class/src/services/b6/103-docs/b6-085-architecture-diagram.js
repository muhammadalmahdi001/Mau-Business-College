// B6-085: draws the architecture from the running system: service groups, how many services and routes each has, and the data stores they use, as a Mermaid diagram.
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'architecture-diagram',
  code: 'B6-085',
  group: 'docs6',
  order: 750,
  who: ['admin', 'auditor'],
  name: 'Architecture diagram generated from the loaded services and routes',
  closes: {
    'LC-615': ['P', 'Architecture diagram generated from the running system (part of the documentation set)'],
  },
  st: 'P',
  limit:
    'Shows structure (groups, routes, stores). Deployment, network and trust-boundary drawings still need to be drawn by people who know the hosting.',
  summary:
    'Counts services per group from the registry and routes per first path segment from the route table, and writes a Mermaid flowchart. Paste it into any Mermaid viewer or the docs page.',
  actions: [get('Diagram', '/api/v1/b6/docs/architecture', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/architecture', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const groups = new Map();
      for (const v of Object.values(ctx.registry)) {
        const g = (v.file || '').split('/').slice(0, 2).join('/') || 'core';
        const e = groups.get(g) || new Set();
        e.add(v.service);
        groups.set(g, e);
      }
      const segs = new Map();
      for (const rt of ctx.routeTable) {
        const s = rt.p.split('/').slice(3, 4)[0] || 'root';
        segs.set(s, (segs.get(s) || 0) + 1);
      }
      const id = s => s.replace(/[^a-z0-9]/gi, '_');
      const L = [
        'flowchart LR',
        '  Browser[Browser: ES-module UI] -->|HTTPS + SSE| API[HTTP API]',
        '  API --> Hooks[Auth, RBAC, rate limit, around-hooks]',
        '  Hooks --> Svc[Services]',
      ];
      for (const [g, s] of [...groups.entries()].slice(0, 40))
        L.push(`  Svc --> ${id('g' + g)}["${g}: ${s.size} services"]`);
      L.push(
        '  Svc --> Store[(JSON store)]',
        '  Svc --> Ledger[(Hash-chained ledger)]',
        '  Ledger --> CP[(Signed checkpoints)]',
        '  Svc --> Files[(Recordings, materials, archive)]',
        '  Svc --> Jobs[Job queue]',
        '  Jobs --> Portal[Main school portal outbox]',
      );
      L.push('', '%% Routes per API area');
      for (const [s, n] of [...segs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25))
        L.push(`%% ${s}: ${n} routes`);
      return {
        mermaid: L.join('\n'),
        services: ctx.services.length,
        routes: ctx.routeTable.length,
        groups: groups.size,
      };
    });
  },
});
