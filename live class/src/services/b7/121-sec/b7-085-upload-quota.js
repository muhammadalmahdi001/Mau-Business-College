// B7-085: each person has a daily upload allowance for class materials, so one account cannot fill the disk.
import { svc, get, kv, b7t, DAY_MS } from '../../../lib/b7.js';
export default svc({
  id: 'upload-quota',
  code: 'B7-085',
  group: 'sec7',
  order: 951,
  who: ['admin'],
  name: 'Upload quota: daily upload allowance per person for class materials',
  summary:
    'Counts the bytes of every material upload per person per rolling day. Trainers may upload 600 MB a day and administrators 2 GB (changeable); a request that would pass the limit is refused with 413 upload_quota_exceeded and the remaining allowance. Admins can read the top users.',
  actions: [
    get(
      'Today’s uploads',
      '/api/v1/b7/ops/upload-quota',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'mb', label: 'MB in last 24 h' },
          { key: 'limitMb', label: 'Limit MB' },
        ],
      },
      { auto: true },
    ),
  ],
  init(ctx) {
    const U = b7t(ctx)('uploads');
    const cfg = ctx.kit.cfg('upload-quota', { trainerMb: 600, adminMb: 2048, studentMb: 0 });
    const lim = u =>
      (u.role === 'admin'
        ? cfg.get().adminMb
        : u.role === 'trainer'
          ? cfg.get().trainerMb
          : cfg.get().studentMb) * 1048576;
    const used = uid =>
      U.where(x => x.userId === uid && Date.now() - x.at < DAY_MS).reduce((s, x) => s + x.bytes, 0);
    ctx.hooks.around.push(async (r, rt, next) => {
      if (rt.method !== 'POST' || !/\/materials$/.test(rt.p) || !r.user) return next();
      const size = r.raw?.length || 0;
      const l = lim(r.user),
        u = used(r.user.id);
      if (u + size > l)
        throw new ctx.HttpError(413, 'upload_quota_exceeded', {
          remainingBytes: Math.max(0, l - u),
          limitMb: l / 1048576,
        });
      const out = await next();
      U.insert({ at: Date.now(), userId: r.user.id, bytes: size });
      for (const x of U.where(x => Date.now() - x.at > 3 * DAY_MS)) U.remove(x.id);
      return out;
    });
    ctx.route('GET', '/api/v1/b7/ops/upload-quota', { need: 'admin' }, () => {
      const by = new Map();
      for (const x of U.where(x => Date.now() - x.at < DAY_MS))
        by.set(x.userId, (by.get(x.userId) || 0) + x.bytes);
      return {
        rows: [...by]
          .map(([uid, b]) => ({
            name: ctx.kit.userName(uid),
            mb: Math.round(b / 10485.76) / 100,
            limitMb: lim(ctx.db.t('users').get(uid)) / 1048576,
          }))
          .sort((a, b) => b.mb - a.mb)
          .slice(0, 50),
      };
    });
    ctx.route('PUT', '/api/v1/b7/ops/upload-quota', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { trainerMb: 'int:1..20000?', adminMb: 'int:1..50000?' });
      const v = cfg.set(b);
      ctx.log.audit(r, 'b7.upload_quota.changed', v);
      return { config: v };
    });
  },
});
