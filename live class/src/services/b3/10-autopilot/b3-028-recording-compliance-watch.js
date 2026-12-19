// B3-028: for classes whose policy says recording is REQUIRED, alerts if nobody started a recording N minutes into the live class and again if the class ended with none.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 5 };
export default {
  id: 'recording-compliance-watch',
  order: 119.7,
  group: 'autopilot',
  codes: {
    'B3-028': [
      'P',
      'Recording compliance watch: detects missing required recordings and alerts',
      'Detects only; the server cannot start a recording (recording is composed in the trainer browser)',
    ],
  },
  closes: { 'LC-241': ['P', 'Detection and alerting only; cannot force the trainer client to record'] },
  ui: autoUi('recording-compliance-watch', {
    title: 'Recording compliance watch',
    summary:
      'Required-recording classes: alert staff when live for N minutes without an active/complete recording; alert admins when a class ends with none.',
    def: DEF,
    labels: { afterMin: 'Alert after N min live' },
    rows: 'issues',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'status', label: 'State' },
      { key: 'issue', label: 'Issue' },
    ],
  }),
  init(ctx) {
    const has = s =>
      ctx.db
        .t('recordings')
        .count(
          x =>
            x.sessionId === s.id && ['recording', 'finalizing', 'complete', 'incomplete'].includes(x.state),
        ) > 0;
    const issues = c =>
      ctx.kit
        .sessionsWhere(
          (s, cls) =>
            cls.policy.recording === 'required' &&
            ctx.sysconf.recordingEnabled !== false &&
            ((s.status === 'live' && s.actualStart && Date.now() - s.actualStart >= c.afterMin * 60000) ||
              (s.status === 'ended' && s.actualEnd && Date.now() - s.actualEnd < 7 * 86400000)) &&
            !has(s),
        )
        .map(s => ({ s, issue: s.status === 'live' ? 'not recording' : 'ended without any recording' }));
    ctx.kit.auto('recording-compliance-watch', DEF, {
      ranges: { afterMin: '1..120' },
      title: 'Recording compliance watch',
      every: [
        30000,
        c => {
          let n = 0;
          for (const { s, issue } of issues(c)) {
            const al = ctx.kit.alert({
              kind: 'recording.required_missing',
              key: `recreq:${s.id}:${s.status}`,
              severity: s.status === 'live' ? 'warn' : 'critical',
              sessionId: s.id,
              alsoAdmins: s.status !== 'live',
              ttlMs: 12 * 3600000,
              text: `${ctx.kit.cls(s).title}: recording is required but ${issue}.`,
            });
            if (!al.duplicate) n++;
          }
          return { alerts: n };
        },
      ],
      extra: (r, c) => ({
        issues: issues(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({ title: ctx.kit.cls(x.s).title, status: x.s.status, issue: x.issue })),
      }),
    });
  },
};
