// B6-041: sorts incident and behaviour reports by urgency from their words and severity, sets a response deadline and escalates the ones that miss it.
import { autoSvc } from '../../../lib/b6.js';
const URGENT =
    /\b(threat|kill|suicide|self[- ]harm|harass|stalk|blackmail|nude|naked|abus|assault|weapon|racis|hate)\w*/i,
  MEDIUM = /\b(insult|bully|spam|offensive|cheat|impersonat|inappropriate|disrupt|swear)\w*/i;
export const triage = i => {
  const t = (i.text || '') + ' ' + (i.kind || '');
  const lvl =
    i.severity === 'high' || URGENT.test(t)
      ? 'urgent'
      : i.severity === 'medium' || MEDIUM.test(t)
        ? 'priority'
        : 'routine';
  return { level: lvl, dueMs: { urgent: 4, priority: 24, routine: 72 }[lvl] * 3600000 };
};
export default autoSvc({
  id: 'abuse-report-triage',
  code: 'B6-041',
  group: 'security6',
  order: 660,
  name: 'Abuse report triage: urgency, deadline and escalation for behaviour and media reports',
  closes: { 'LC-388': ['B', 'Reports ranked by urgency with a response deadline and automatic escalation'] },
  summary:
    'Reads open incident reports (technical and behaviour). Words such as threats, harassment or self-harm make a report urgent (4 h); other behaviour words make it priority (24 h); everything else is routine (72 h). A report past its deadline alerts the administrators once a day.',
  def: {},
  everyMs: 600000,
  rows: 'rows',
  cols: [
    { key: 'level', label: 'Level' },
    { key: 'kind', label: 'Kind' },
    { key: 'text', label: 'Report' },
    { key: 'dueIn', label: 'Due in (min)' },
    { key: 'overdue', label: 'Overdue', fmt: 'bool' },
  ],
  run(ctx) {
    let esc = 0;
    for (const i of ctx.db.t('incidents').where(x => x.status === 'open')) {
      const t = triage(i);
      if (Date.now() > i.createdAt + t.dueMs) {
        ctx.kit.alert({
          kind: 'incident.overdue',
          severity: t.level === 'urgent' ? 'critical' : 'warning',
          sessionId: i.sessionId || null,
          text: `${t.level} report not handled in time: ${String(i.text).slice(0, 100)}`,
          audience: 'admins',
          key: 'b6:inc:' + i.id,
          ttlMs: 864e5,
        });
        esc++;
      }
    }
    return { escalated: esc };
  },
  extra: ctx => ({
    rows: ctx.db
      .t('incidents')
      .where(x => x.status === 'open')
      .map(i => {
        const t = triage(i);
        const due = i.createdAt + t.dueMs - Date.now();
        return {
          level: t.level,
          kind: i.kind,
          text: String(i.text).slice(0, 120),
          dueIn: Math.round(due / 60000),
          overdue: due < 0,
        };
      })
      .sort(
        (a, b) =>
          ({ urgent: 0, priority: 1, routine: 2 })[a.level] -
            { urgent: 0, priority: 1, routine: 2 }[b.level] || a.dueIn - b.dueIn,
      ),
  }),
});
