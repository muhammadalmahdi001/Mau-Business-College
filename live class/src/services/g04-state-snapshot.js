export default {
  id: 'state-snapshot',
  order: 47,
  codes: {
    'LC-180': ['B', 'Save and restore classroom state (whiteboard, agenda, notes, outcomes, polls config)'],
  },
  init(ctx) {
    const KEEP = ['wb', 'agenda', 'sharednotes', 'outcomes', 'timer', 'media'];
    ctx.route('POST', '/api/v1/sessions/:sid/state/snapshot', { need: 'staff' }, r => {
      const rows = ctx.db.t('sstate').where(x => x.sessionId === r.session.id && KEEP.includes(x.name));
      const snap = ctx.db.t('state_snapshots').insert({
        sessionId: r.session.id,
        by: r.user.id,
        state: JSON.parse(JSON.stringify(Object.fromEntries(rows.map(x => [x.name, x.v])))),
        ts: Date.now(),
      });
      return { snapshotId: snap.id, parts: rows.map(x => x.name) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/state/restore', { need: 'staff' }, r => {
      const snaps = ctx.db
        .t('state_snapshots')
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => b.ts - a.ts);
      const snap = r.body.snapshotId ? snaps.find(x => x.id === r.body.snapshotId) : snaps[0];
      if (!snap) throw new ctx.HttpError(404, 'no_snapshot');
      for (const [name, v] of Object.entries(snap.state)) {
        const row = ctx.db.t('sstate').get(r.session.id + ':' + name);
        if (row) ctx.db.t('sstate').update(row.id, { v: JSON.parse(JSON.stringify(v)) });
      }
      ctx.rt.publish(r.session.id, 'state.restored', {});
      ctx.log.audit(r, 'state.restored', { snapshotId: snap.id });
      return { restored: Object.keys(snap.state) };
    });
  },
};
