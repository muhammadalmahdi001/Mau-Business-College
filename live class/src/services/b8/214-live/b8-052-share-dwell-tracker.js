// B8-052: how long each person shared their screen, from the ledger’s start/stop events, and who dominated the class.
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'share-dwell-tracker',
  code: 'B8-052',
  group: 'live8',
  order: 1310,
  scope: 'session',
  who: ['teaching'],
  path: '/api/v1/sessions/:sid/b8/share-dwell',
  need: { need: 'teaching' },
  name: 'Share dwell tracker: screen-sharing time per person',
  summary:
    'Pairs each “screenshare.start” ledger event with the next stop (or the class end, or now for a live class) for the same session and sums the time per sharer. Share of class = shared time ÷ class duration. One person sharing more than 60% of a class is flagged.',
  cols: [
    { key: 'name', label: 'Sharer' },
    { key: 'seconds', label: 'Seconds shared' },
    { key: 'sharePct', label: 'Share of class %' },
    { key: 'turns', label: 'Turns' },
  ],
  run(ctx, r) {
    const s = r.session;
    const ev = ctx.audit
      .read()
      .filter(e => e.sessionId === s.id && /^screenshare\.(start|stop)$/.test(e.type))
      .sort((a, b) => a.seq - b.seq);
    const end = s.actualEnd || Date.now(),
      start = s.actualStart || s.plannedStart;
    const dur = Math.max(1, end - start);
    const by = new Map();
    let open = null;
    const close = at => {
      if (!open) return;
      const x = by.get(open.by) || { ms: 0, turns: 0 };
      x.ms += Math.max(0, at - open.ts);
      x.turns++;
      by.set(open.by, x);
      open = null;
    };
    for (const e of ev) {
      if (e.type === 'screenshare.start') {
        close(e.ts);
        open = { by: e.actorId, ts: e.ts };
      } else close(e.ts);
    }
    close(end);
    const rows = [...by]
      .map(([u, x]) => ({
        name: ctx.kit.userName(u),
        seconds: round(x.ms / 1000, 1),
        sharePct: round((100 * x.ms) / dur, 1),
        turns: x.turns,
      }))
      .sort((a, b) => b.seconds - a.seconds);
    return {
      rows,
      monopolised: rows.length > 0 && rows[0].sharePct > 60,
      summary: rows.length
        ? `${rows[0].name} shared the most (${rows[0].sharePct}% of the class).`
        : 'No screen sharing recorded.',
    };
  },
});
