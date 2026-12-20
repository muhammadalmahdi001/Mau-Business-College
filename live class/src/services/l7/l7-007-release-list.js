// L7-007: list the scheduled releases of a class's materials. Scheduling and cancelling already existed, but a trainer could
// not see what was still waiting, so they could not tell whether a release was set or had already happened.
import { b7t } from '../../lib/b7.js';
export default {
  id: 'l7-release-list',
  order: 7307,
  group: 'l7',
  codes: {
    'L7-007': [
      'B',
      'List scheduled material releases for a class: waiting, released and cancelled, newest first',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/material-releases', { need: 'teaching' }, r => {
      const T = b7t(ctx)('releases');
      const rows = T.where(x => x.sessionId === r.session.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(x => ({
          id: x.id,
          materialId: x.materialId,
          title: x.title,
          releaseAt: x.releaseAt,
          state: x.state,
          by: ctx.kit.userName(x.by),
        }));
      return { rows, waiting: rows.filter(x => x.state === 'waiting').length };
    });
  },
};
