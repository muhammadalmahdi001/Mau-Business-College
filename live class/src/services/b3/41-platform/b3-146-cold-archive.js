// B3-146: packs the data of long-finished classes (chat, polls, quizzes, feedback, telemetry …) into one gzip-compressed JSON file per class with a SHA-256 recorded in the ledger; optionally, after re-reading and verifying the file, removes only the high-volume telemetry rows from the live store.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { sha256 } from '../../../core/util.js';
import { autoUi } from '../../../core/kit.js';
const DEF = { afterDays: 180, pruneTelemetry: false, perRun: 5 };
const KEEP_TABLES = [
  'chat',
  'polls',
  'poll_responses',
  'questions',
  'quizzes',
  'quiz_attempts',
  'feedback',
  'att_corrections',
  'quality',
  'media_events',
  'mevents',
  'b3_focus',
  'b3_device_reports',
  'b3_caption_lines',
  'rec_marks',
];
const TELEMETRY = ['quality', 'media_events', 'b3_focus', 'b3_device_reports'];
export default {
  id: 'cold-archive',
  order: 201.2,
  group: 'platform',
  codes: {
    'B3-146': [
      'P',
      'Cold archive: verified per-class gzip archives; optional telemetry pruning',
      'local disk only: no off-site copy; attendance, recordings and the ledger are never pruned; restore is read-only inspection, not re-import',
    ],
  },
  ui: autoUi('cold-archive', {
    title: 'Cold archive',
    summary:
      'Classes ended more than N days ago and not under legal hold are written to data/archive/<session>.json.gz and read back to confirm the hash. Pruning (off by default) then removes only quality, media-event, focus and device telemetry rows of that class. Attendance, recordings and the audit ledger are untouched.',
    def: DEF,
    labels: {
      afterDays: 'Archive classes older than (days)',
      pruneTelemetry: 'Prune telemetry after verified archive',
      perRun: 'Classes per run',
    },
    who: ['admin'],
    rows: 'archives',
    cols: [
      { key: 'sessionId', label: 'Class' },
      { key: 'rows', label: 'Rows' },
      { key: 'kb', label: 'KB' },
      { key: 'pruned', label: 'Pruned rows' },
      { key: 'at', label: 'Archived', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'archive');
    fs.mkdirSync(dir, { recursive: true });
    const KV = () => ctx.db.t('kv');
    const idx = () => KV().get('b3archive')?.v || [];
    const save = v =>
      KV().get('b3archive') ? KV().update('b3archive', { v }) : KV().insert({ id: 'b3archive', v });
    const held = sid => !!ctx.db.t('legal_holds').find(h => h.sessionId === sid && !h.releasedAt);
    const archive = (s, c) => {
      const data = {};
      let rows = 0;
      for (const t of KEEP_TABLES) {
        const r = ctx.db.t(t).where(x => x.sessionId === s.id);
        if (r.length) {
          data[t] = r;
          rows += r.length;
        }
      }
      const buf = zlib.gzipSync(JSON.stringify({ sessionId: s.id, archivedAt: Date.now(), data }));
      const f = path.join(dir, s.id.replace(/[^\w-]/g, '_') + '.json.gz');
      fs.writeFileSync(f, buf);
      const hash = sha256(buf.toString('latin1'));
      const back = fs.readFileSync(f);
      if (sha256(back.toString('latin1')) !== hash || JSON.parse(zlib.gunzipSync(back)).sessionId !== s.id)
        throw new Error('verify_failed');
      let pruned = 0;
      if (c.pruneTelemetry)
        for (const t of TELEMETRY)
          for (const x of ctx.db.t(t).where(y => y.sessionId === s.id)) {
            ctx.db.t(t).remove(x.id);
            pruned++;
          }
      ctx.audit.append({
        type: 'archive.created',
        sessionId: s.id,
        actorId: 'system',
        payload: { file: path.basename(f), sha256: hash, rows, pruned },
      });
      return {
        sessionId: s.id,
        file: path.basename(f),
        sha256: hash,
        rows,
        kb: Math.round(buf.length / 102.4) / 10,
        pruned,
        at: Date.now(),
      };
    };
    ctx.kit.auto('cold-archive', DEF, {
      ranges: { afterDays: '30..3650', perRun: '1..50' },
      title: 'Cold archive',
      every: [
        3600000,
        c => {
          const done = new Set(idx().map(x => x.sessionId));
          const cut = Date.now() - c.afterDays * 86400000;
          const out = [];
          for (const s of ctx.kit.sessionsWhere(
            x =>
              ['ended', 'archived'].includes(x.status) &&
              (x.actualEnd || x.plannedEnd) < cut &&
              !done.has(x.id) &&
              !held(x.id),
          )) {
            if (out.length >= c.perRun) break;
            try {
              out.push(archive(s, c));
            } catch (e) {
              ctx.kit.alert({
                kind: 'platform.archive_fail',
                key: 'arch:' + s.id,
                severity: 'warn',
                audience: ctx.kit.adminIds(),
                text: `Archive of ${s.id} failed verification: ${e.message}`,
              });
            }
          }
          if (out.length) save([...idx(), ...out].slice(-1000));
          return { archived: out.length };
        },
      ],
      extra: () => ({ archives: idx().slice(-30).reverse() }),
    });
    ctx.route('GET', '/api/v1/b3/archive/verify', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64' });
      const e = idx().find(x => x.sessionId === b.sessionId);
      if (!e) throw new ctx.HttpError(404, 'not_archived');
      const f = path.join(dir, e.file);
      if (!fs.existsSync(f)) return { ok: false, reason: 'file_missing' };
      const ok = sha256(fs.readFileSync(f).toString('latin1')) === e.sha256;
      return { ok, rows: e.rows, archivedAt: e.at };
    });
  },
};
