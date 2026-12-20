// L2-004: personal class notes for learners. The older private-notes route is for teaching staff only, so
// learners had nowhere to write. Notes are per class, private to the learner, versioned (a second device
// cannot silently overwrite the first), taggable, and may carry time marks that point into a replay.
import { learnerService, needSessionView, sessionsOfUser } from '../../lib/l2.js';

const MAX_TEXT = 50000;
const MAX_TAGS = 8;
const MAX_MARKS = 300;

const cleanTags = tags =>
  [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .map(t =>
          String(t)
            .toLowerCase()
            .replace(/[^\p{L}\p{N}_-]/gu, '')
            .slice(0, 24),
        )
        .filter(Boolean),
    ),
  ].slice(0, MAX_TAGS);

const cleanMarks = marks =>
  (Array.isArray(marks) ? marks : [])
    .map(m => ({
      t: Math.max(0, Math.round(Number(m?.t) * 10) / 10),
      text: String(m?.text ?? '').slice(0, 300),
      recId: m?.recId ? String(m.recId).slice(0, 64) : null,
    }))
    .filter(m => Number.isFinite(m.t))
    .sort((a, b) => a.t - b.t)
    .slice(0, MAX_MARKS);

const words = text => (String(text).match(/[\p{L}\p{N}'-]+/gu) || []).length;
const snippet = text => String(text).replace(/\s+/g, ' ').trim().slice(0, 160);

export default learnerService({
  id: 'l2-learner-notes',
  code: 'L2-004',
  order: 7004,
  text: 'Learner personal notes per class: versioned text, tags, pinned flag and replay time marks, with list, search and export',
  routes(ctx, T) {
    const notes = () => T('notes');
    const mine = (uid, sid) => notes().find(n => n.userId === uid && n.sessionId === sid);
    const shape = (n, view) => ({
      sessionId: n.sessionId,
      title:
        view?.title ||
        ctx.db.t('classes').get(ctx.db.t('sessions').get(n.sessionId)?.classId)?.title ||
        'Class',
      date: view?.plannedStart ?? ctx.db.t('sessions').get(n.sessionId)?.plannedStart ?? null,
      text: n.text,
      tags: n.tags || [],
      pinned: !!n.pinned,
      marks: n.marks || [],
      version: n.version || 0,
      updatedAt: n.updatedAt || n.createdAt,
      words: words(n.text),
    });

    ctx.route('GET', '/api/v1/learner/notes', { need: 'any', roles: ['student'] }, r => {
      const q = String(r.query?.q || '')
        .trim()
        .toLowerCase();
      const tag = String(r.query?.tag || '')
        .trim()
        .toLowerCase();
      const views = new Map(sessionsOfUser(ctx, r.user).map(s => [s.id, s]));
      const rows = notes()
        .where(n => n.userId === r.user.id && views.has(n.sessionId))
        .filter(n => !tag || (n.tags || []).includes(tag))
        .filter(
          n =>
            !q || n.text.toLowerCase().includes(q) || views.get(n.sessionId).title.toLowerCase().includes(q),
        )
        .map(n => {
          const full = shape(n, views.get(n.sessionId));
          return { ...full, text: undefined, snippet: snippet(n.text), marks: full.marks.length };
        })
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
      const tags = {};
      for (const n of notes().where(x => x.userId === r.user.id))
        for (const t of n.tags || []) tags[t] = (tags[t] || 0) + 1;
      return { notes: rows, tags, total: rows.length };
    });

    ctx.route('GET', '/api/v1/learner/notes-export', { need: 'any', roles: ['student'] }, r => {
      const views = new Map(sessionsOfUser(ctx, r.user).map(s => [s.id, s]));
      return {
        exportedAt: Date.now(),
        notes: notes()
          .where(n => n.userId === r.user.id && views.has(n.sessionId))
          .map(n => shape(n, views.get(n.sessionId)))
          .sort((a, b) => (a.date || 0) - (b.date || 0)),
      };
    });

    ctx.route('GET', '/api/v1/learner/notes/:sid', { need: 'any', roles: ['student'] }, r => {
      const view = needSessionView(ctx, r.user, r.params.sid);
      const n = mine(r.user.id, view.id);
      return n
        ? shape(n, view)
        : {
            sessionId: view.id,
            title: view.title,
            date: view.plannedStart,
            text: '',
            tags: [],
            pinned: false,
            marks: [],
            version: 0,
            updatedAt: null,
            words: 0,
          };
    });

    ctx.route('PUT', '/api/v1/learner/notes/:sid', { need: 'any', roles: ['student'] }, r => {
      const view = needSessionView(ctx, r.user, r.params.sid);
      const b = r.body || {};
      if (typeof b.text !== 'string')
        throw new ctx.HttpError(400, 'validation failed', { errors: ['text must be a string'] });
      if (b.text.length > MAX_TEXT) throw new ctx.HttpError(413, 'note_too_long', { max: MAX_TEXT });
      const version = Number.isInteger(b.version) ? b.version : 0;
      const cur = mine(r.user.id, view.id);
      const curVersion = cur?.version || 0;
      if (version !== curVersion) {
        throw new ctx.HttpError(409, 'version_conflict', {
          current: curVersion,
          text: cur?.text ?? '',
          updatedAt: cur?.updatedAt ?? null,
        });
      }
      const patch = {
        text: b.text,
        tags: b.tags === undefined ? cur?.tags || [] : cleanTags(b.tags),
        pinned: b.pinned === undefined ? !!cur?.pinned : !!b.pinned,
        marks: b.marks === undefined ? cur?.marks || [] : cleanMarks(b.marks),
        version: curVersion + 1,
        updatedAt: Date.now(),
      };
      const saved = cur
        ? notes().update(cur.id, patch)
        : notes().insert({ userId: r.user.id, sessionId: view.id, ...patch });
      return shape(saved, view);
    });

    ctx.route('DELETE', '/api/v1/learner/notes/:sid', { need: 'any', roles: ['student'] }, r => {
      const view = needSessionView(ctx, r.user, r.params.sid);
      const cur = mine(r.user.id, view.id);
      if (cur) notes().remove(cur.id);
      return { deleted: !!cur };
    });
  },
});
