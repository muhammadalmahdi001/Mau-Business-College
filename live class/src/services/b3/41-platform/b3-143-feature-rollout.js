// B3-143: percentage rollout of a feature flag: a person is in or out by a stable hash of their id and the flag name, so the same person always gets the same answer while the percentage is raised step by step.
import crypto from 'node:crypto';
export default {
  id: 'feature-rollout',
  order: 200.9,
  group: 'platform',
  codes: { 'B3-143': ['B', 'Feature rollout: stable per-user percentage buckets for flags'] },
  ui: {
    scope: 'global',
    who: ['admin', 'trainer', 'student'],
    title: 'Feature rollout',
    summary:
      'Set a flag to 0–100%. Bucket = first 4 bytes of SHA-256(flag + user id) ÷ 2³² × 100, so raising 10 → 25 only ever adds people. "My flags" shows what is on for you.',
    actions: [
      {
        id: 'mine',
        label: 'My flags',
        method: 'GET',
        path: '/api/v1/b3/rollout/me',
        fields: [],
        auto: true,
        who: ['admin', 'trainer', 'student'],
        render: {
          type: 'table',
          rows: 'flags',
          cols: [
            { key: 'flag', label: 'Flag' },
            { key: 'percent', label: 'Rollout %' },
            { key: 'on', label: 'On for me' },
          ],
        },
      },
      {
        id: 'set',
        label: 'Set rollout',
        method: 'PUT',
        path: '/api/v1/b3/rollout',
        fields: [
          { name: 'flag', label: 'Flag name' },
          { name: 'percent', label: 'Percent', type: 'number', default: 10 },
        ],
        who: ['admin'],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const all = () => KV().get('b3rollout')?.v || {};
    const bucket = (flag, uid) =>
      (crypto
        .createHash('sha256')
        .update(flag + ':' + uid)
        .digest()
        .readUInt32BE(0) /
        2 ** 32) *
      100;
    ctx.b3.rollout = {
      enabled: (flag, uid) => {
        const p = all()[flag];
        return p === undefined ? ctx.flag?.(flag) !== false : bucket(flag, uid) < p;
      },
      bucket,
    };
    ctx.route('GET', '/api/v1/b3/rollout/me', { need: 'any' }, r => ({
      flags: Object.entries(all()).map(([flag, percent]) => ({
        flag,
        percent,
        on: bucket(flag, r.user.id) < percent,
      })),
    }));
    ctx.route('PUT', '/api/v1/b3/rollout', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { flag: 'str:2..40', percent: 'num:0..100' });
      if (!/^[a-z0-9_.-]+$/i.test(b.flag)) throw new ctx.HttpError(400, 'bad_flag_name');
      const cur = { ...all(), [b.flag]: b.percent };
      KV().get('b3rollout') ? KV().update('b3rollout', { v: cur }) : KV().insert({ id: 'b3rollout', v: cur });
      ctx.kit.audit(
        'rollout.set',
        { flag: b.flag, percent: b.percent },
        { actorId: r.user.id, actorRole: 'admin' },
      );
      return { flag: b.flag, percent: b.percent };
    });
  },
};
