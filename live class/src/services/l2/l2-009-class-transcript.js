// L2-009: the caption lines of a class as a transcript the learner can search while watching the replay.
// Lines come from the live caption relay (typed by staff or recognised by the trainer's browser), so a class
// that ran without captions has no transcript. Each recording gets an offset: caption times are measured from
// the start of the class, and a recording may have started a little later.
import { learnerService, needSessionView } from '../../lib/l2.js';

const MAX_LINES = 5000;

export function recordingOffsets(session, recordings) {
  return recordings.map(r => ({
    id: r.id,
    offsetSec:
      session.actualStart && r.startedAt
        ? Math.round(((r.startedAt - session.actualStart) / 1000) * 10) / 10
        : 0,
  }));
}

export default learnerService({
  id: 'l2-class-transcript',
  code: 'L2-009',
  order: 7009,
  text: 'Class transcript from stored caption lines, with the time offset of each recording, for the replay study player',
  routes(ctx) {
    ctx.route('GET', '/api/v1/learner/sessions/:sid/transcript', { need: 'any', roles: ['student'] }, r => {
      const view = needSessionView(ctx, r.user, r.params.sid);
      if (!['ended', 'archived'].includes(view.status)) throw new ctx.HttpError(409, 'class_not_finished');
      const session = ctx.db.t('sessions').get(view.id);
      const lines = ctx.db
        .t('b3_caption_lines')
        .where(x => x.sessionId === view.id)
        .sort((a, b) => a.tRel - b.tRel || a.ts - b.ts)
        .slice(0, MAX_LINES)
        .map(({ id, text, lang, tRel }) => ({ id, text, lang, tRel }));
      const recordings = ctx.db.t('recordings').where(x => x.sessionId === view.id && x.state === 'complete');
      return {
        sessionId: view.id,
        count: lines.length,
        truncated: lines.length === MAX_LINES,
        lines,
        recordings: recordingOffsets(session, recordings),
      };
    });
  },
});
