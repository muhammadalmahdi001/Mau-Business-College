// L2-012: a learner's own key dates: exams, CATs, assignment deadlines and anything else they want to count down
// to. They are private to the learner and kept on the account, so they follow the person between devices.
import { learnerService } from '../../lib/l2.js';

const KINDS = ['exam', 'cat', 'assignment', 'other'];
const MAX_PER_LEARNER = 100;
const DAY = 86400000;

export function cleanDate(ctx, b, { partial = false } = {}, now = Date.now()) {
  const out = {};
  const fail = (field, why) => {
    throw new ctx.HttpError(400, 'invalid_date_entry', { field, why });
  };
  if (!partial || b.title !== undefined) {
    const t = typeof b.title === 'string' ? b.title.trim() : '';
    if (!t) fail('title', 'required');
    if (t.length > 80) fail('title', 'too_long');
    out.title = t;
  }
  if (!partial || b.kind !== undefined) {
    if (!KINDS.includes(b.kind)) fail('kind', 'unknown');
    out.kind = b.kind;
  }
  if (!partial || b.at !== undefined) {
    if (!Number.isFinite(b.at)) fail('at', 'required');
    if (b.at < now - 365 * DAY || b.at > now + 730 * DAY) fail('at', 'out_of_range');
    out.at = Math.round(b.at);
  }
  if (b.note !== undefined) {
    if (typeof b.note !== 'string' || b.note.length > 300) fail('note', 'too_long');
    out.note = b.note.trim();
  }
  if (b.done !== undefined) {
    if (typeof b.done !== 'boolean') fail('done', 'not_boolean');
    out.done = b.done;
  }
  return out;
}

export default learnerService({
  id: 'l2-key-dates',
  code: 'L2-012',
  order: 7012,
  text: 'Learner key dates: private exams, CATs and deadlines with notes and done state, create, update, delete and list',
  routes(ctx, T) {
    const mine = r => T('dates').where(d => d.userId === r.user.id);
    const own = r => {
      const row = T('dates').get(r.params.id);
      if (!row || row.userId !== r.user.id) throw new ctx.HttpError(404, 'date_not_found');
      return row;
    };
    const view = ({ id, title, kind, at, note, done }) => ({
      id,
      title,
      kind,
      at,
      note: note || '',
      done: !!done,
    });

    ctx.route('GET', '/api/v1/learner/dates', { need: 'any', roles: ['student'] }, r => ({
      dates: mine(r)
        .sort((a, b) => a.at - b.at)
        .map(view),
      kinds: KINDS,
    }));

    ctx.route('POST', '/api/v1/learner/dates', { need: 'any', roles: ['student'] }, r => {
      if (mine(r).length >= MAX_PER_LEARNER)
        throw new ctx.HttpError(409, 'too_many_dates', { max: MAX_PER_LEARNER });
      const clean = cleanDate(ctx, r.body || {});
      return view(
        T('dates').insert({ userId: r.user.id, note: '', done: false, createdAt: Date.now(), ...clean }),
      );
    });

    ctx.route('PUT', '/api/v1/learner/dates/:id', { need: 'any', roles: ['student'] }, r => {
      const row = own(r);
      return view(T('dates').update(row.id, cleanDate(ctx, r.body || {}, { partial: true })));
    });

    ctx.route('DELETE', '/api/v1/learner/dates/:id', { need: 'any', roles: ['student'] }, r => {
      T('dates').remove(own(r).id);
      return { deleted: true };
    });
  },
});
