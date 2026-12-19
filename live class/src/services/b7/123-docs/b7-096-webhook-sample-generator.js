// B7-096: sample events and ready-made signatures for both directions of the portal integration, so the portal team can test their receiver and sender.
import crypto from 'node:crypto';
import { svc, get, kv, hmacHex } from '../../../lib/b7.js';
import { SCHEMAS } from '../113-portal/b7-028-portal-event-schema-validator.js';
const SAMPLE = { string: 'example-value', number: 1, boolean: true };
export default svc({
  id: 'webhook-sample-generator',
  code: 'B7-096',
  group: 'docs7',
  order: 972,
  who: ['admin'],
  name: 'Webhook sample generator: example payloads and signatures for outbound and inbound portal events',
  summary:
    'Outbound: one example payload per event type built from the written event schema. Inbound: example roster.changed, user.deactivated and timetable.changed bodies, each with the timestamp and the x-portal-signature header computed with a demonstration secret, plus the exact signing recipe. Examples never use the real secret.',
  actions: [get('Samples', '/api/v1/b7/docs/webhook-samples', kv('samples'), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/docs/webhook-samples', { need: 'admin' }, () => {
      const demo = 'demo-secret-not-real',
        ts = Date.now();
      const outbound = Object.fromEntries(
        Object.entries(SCHEMAS).map(([t, sc]) => [
          t,
          Object.fromEntries(
            Object.entries(sc).map(([k, ty]) => [k, k.toLowerCase().includes('id') ? 'abc123' : SAMPLE[ty]]),
          ),
        ]),
      );
      const inbound = {};
      for (const [type, data] of [
        ['roster.changed', { cohortId: 'C2026-ICT' }],
        ['user.deactivated', { externalId: 'ST001' }],
        ['timetable.changed', { cohortId: 'C2026-ICT' }],
      ]) {
        const body = JSON.stringify({ id: 'evt_' + crypto.randomBytes(4).toString('hex'), type, data });
        inbound[type] = {
          body,
          headers: { 'x-portal-timestamp': String(ts), 'x-portal-signature': hmacHex(demo, ts + '.' + body) },
        };
      }
      return {
        samples: {
          signing:
            'x-portal-signature = hex(HMAC-SHA256(secret, timestamp + "." + rawBody)); timestamp in milliseconds; must be within 5 minutes',
          endpoint: 'POST /api/v1/integration/b7/portal-events',
          demoSecret: demo,
          outboundPayloads: outbound,
          inbound,
        },
      };
    });
  },
});
