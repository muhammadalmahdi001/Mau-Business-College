// B3-153: compares the portal's timetable with the classes held here (matched by timetable reference) and lists what is missing here, extra here, or has different time, cohort or lead, without changing anything.
export default {
  id: 'timetable-sync-diff',
  order: 210.2,
  group: 'integration',
  codes: {
    'B3-153': [
      'P',
      'Timetable sync diff: portal vs local classes by reference (missing / extra / changed)',
      'read-only comparison: applying changes still goes through the existing integration timetable endpoint; needs the HTTP portal snapshot',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Timetable differences',
    summary:
      'Matches portal timetable entries to classes by timetable reference. "Missing here": portal has it, we do not. "Extra here": we hold a class with a portal reference the portal no longer lists. "Changed": time, cohort or lead differ (more than 60 s on times).',
    actions: [
      {
        id: 'run',
        label: 'Compare',
        method: 'GET',
        path: '/api/v1/b3/portal/timetable-diff',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'diffs',
          cols: [
            { key: 'kind', label: 'Difference' },
            { key: 'ref', label: 'Reference' },
            { key: 'title', label: 'Title' },
            { key: 'detail', label: 'Detail' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/portal/timetable-diff', { need: 'any', roles: ['admin'] }, () => {
      const snap = ctx.b3.portal?.snapshot;
      if (!snap || ctx.b3.portal.mode !== 'http')
        return { diffs: [], note: 'No HTTP portal configured: nothing to compare against.' };
      const diffs = [];
      const local = ctx.db.t('classes').where(c => c.timetableRef);
      const byRef = new Map(local.map(c => [c.timetableRef, c]));
      const seen = new Set();
      for (const t of snap.timetable) {
        seen.add(t.ref);
        const c = byRef.get(t.ref);
        if (!c) {
          diffs.push({
            kind: 'missing here',
            ref: t.ref,
            title: t.title,
            detail: `${t.cohortId} ${new Date(t.startAt).toISOString().slice(0, 16)}`,
          });
          continue;
        }
        const s = ctx.db.t('sessions').find(x => x.classId === c.id);
        const lead = ctx.db.t('users').get(c.leadId)?.externalId;
        const d = [];
        if (c.cohortId !== t.cohortId) d.push(`cohort ${c.cohortId} → ${t.cohortId}`);
        if (s && Math.abs(s.plannedStart - t.startAt) > 60000)
          d.push(
            `start ${new Date(s.plannedStart).toISOString().slice(0, 16)} → ${new Date(t.startAt).toISOString().slice(0, 16)}`,
          );
        if (s && Math.abs(s.plannedEnd - t.endAt) > 60000) d.push('end differs');
        if (lead !== t.leadExternalId) d.push(`lead ${lead} → ${t.leadExternalId}`);
        if (d.length) diffs.push({ kind: 'changed', ref: t.ref, title: c.title, detail: d.join('; ') });
      }
      for (const c of local)
        if (
          !seen.has(c.timetableRef) &&
          ctx.db.t('sessions').find(x => x.classId === c.id && ['scheduled', 'open'].includes(x.status))
        )
          diffs.push({
            kind: 'extra here',
            ref: c.timetableRef,
            title: c.title,
            detail: 'portal no longer lists it',
          });
      return { diffs, syncedAt: snap.at };
    });
  },
};
