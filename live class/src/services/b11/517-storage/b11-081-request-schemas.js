// B11-081: declared request schemas for the older write routes that read their body without a validator, enforced before the handler runs (LC-371).
import { multi, sget } from '../../../lib/b11.js';
const reason = { reason: 'str:0..300?' };
export const SCHEMAS = {
  'POST /api/v1/identity/:uid/deactivate': reason,
  'POST /api/v1/sessions/:sid/revoke/:uid': reason,
  'POST /api/v1/sessions/:sid/start': reason,
  'POST /api/v1/sessions/:sid/pause': reason,
  'POST /api/v1/sessions/:sid/resume': reason,
  'POST /api/v1/sessions/:sid/end': reason,
  'POST /api/v1/sessions/:sid/chat/:mid/pin': { pinned: 'bool?' },
  'POST /api/v1/sessions/:sid/breakouts/return': { userId: 'str:1..64?' },
  'POST /api/v1/sessions/:sid/state/restore': { snapshotId: 'str:1..64?', ts: 'num?' },
  'POST /api/v1/attendance/corrections/:id/approve': { note: 'str:0..500?' },
  'POST /api/v1/attendance/corrections/:id/reject': { note: 'str:0..500?' },
  'POST /api/v1/b7/ui-contract/run': { limit: 'int:1..5000?', actualEnd: 'num?' },
  'POST /api/v1/b7/portal/jwks/refresh': { issuer: 'str:1..300?' },
  'POST /api/v1/b7/credentials/verify': { credential: 'obj?' },
  'POST /api/v1/b7/consent-receipt/verify': { receipt: 'obj?' },
  'POST /api/v1/b8/sched/assessment-weeks': { week: 'str:7..10', cohortId: 'str:1..64' },
  'POST /api/v1/b8/sched/holiday-shifts/apply': { sessionId: 'str:0..64?' },
  'POST /api/v1/b8/sched/series-shift/apply': { force: 'bool?' },
  'POST /api/v1/b8/assess/remark/apply': { questionId: 'str:1..64' },
  'POST /api/v1/sessions/:sid/b8/breakout-groups': { groups: 'num?' },
  'POST /api/v1/b8/comms/language/render': { key: 'str:0..80?' },
  'POST /api/v1/b8/comms/segment/send': { title: 'str:3..80', body: 'str:3..600' },
  'POST /api/v1/b8/comms/bounces': { address: 'str:3..200', kind: 'enum:hard|soft', reason: 'str:0..200?' },
  'POST /api/v1/b8/comms/bounces/lift': { address: 'str:0..200?', id: 'str:0..64?' },
  'POST /api/v1/b8/comms/plain-language': { text: 'str:0..5000?' },
  'POST /api/v1/b8/comms/weekly-summary/send': { asOf: 'str:0..40?' },
  'POST /api/v1/b8/comms/prep-digest/send': { asOf: 'str:0..40?' },
  'POST /api/v1/b8/secure/lockouts/unlock': { externalId: 'str:1..64' },
  'POST /api/v1/b8/secure/inactive-admins/deactivate': { userId: 'str:1..64' },
};
export const compile = key => {
  const [method, pattern] = key.split(' ');
  const re = new RegExp('^' + pattern.replace(/:[A-Za-z_]+/g, '[^/]+') + '$');
  return { method, re, key };
};
export default multi({
  id: 'request-schemas',
  code: 'B11-081',
  group: 'secure11',
  order: 4181,
  who: ['admin'],
  st: 'B',
  limit:
    'Three routes (create class, instant class, timer thresholds) validate through a function in their own code and are not in this table.',
  closes: {
    'LC-371': [
      'B',
      'Every write route found without a validator (29 of 32) now has a declared request schema enforced before its handler; the remaining 3 validate in their own code',
    ],
  },
  name: 'Declared request schemas enforced for older write routes',
  summary:
    'A table of request shapes (field names, types, lengths, allowed values) is applied before the handler of each of the older routes that read their body without a validator. A wrong type, an over-long text or a missing required field is refused with 400 and the field named. The coverage map lists these routes as covered.',
  actions: [
    sget(
      'Schema coverage',
      '/api/v1/b11/validation/schemas',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const comp = Object.keys(SCHEMAS).map(compile);
    ctx.hooks.around.push(async (r, route, next) => {
      if (r.method === 'GET') return next();
      const c = comp.find(x => x.method === r.method && x.re.test(r.path));
      if (c) {
        const body = r.body && typeof r.body === 'object' && !Array.isArray(r.body) ? r.body : {};
        ctx.validate(body, SCHEMAS[c.key]);
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b11/validation/schemas', { need: 'admin' }, () => ({
      result: { covered: comp.length, routes: Object.keys(SCHEMAS) },
    }));
  },
});
