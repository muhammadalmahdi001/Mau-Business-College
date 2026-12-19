// L2-001: the limits a screen needs to show in words. The L1 screens had "21" typed into sentences;
// the screens now read it from here so the text follows the server's real configuration.
import { learnerService } from '../../lib/l2.js';

export default learnerService({
  id: 'l2-public-limits',
  code: 'L2-001',
  order: 7001,
  text: 'Public limits endpoint: hard seat limit and configured seat limit, for screens that state them',
  routes(ctx) {
    ctx.route('GET', '/api/v1/public/limits', { public: true }, () => {
      const hard = ctx.cfg.hardLimit;
      const configured = Number(ctx.sysconf?.maxParticipants) || hard;
      return {
        hardLimit: hard,
        maxParticipants: Math.max(1, Math.min(hard, configured)),
        asOf: Date.now(),
      };
    });
  },
});
