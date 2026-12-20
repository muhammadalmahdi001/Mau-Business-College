// B11-038: accessible labels on controls: names computed the way a screen reader would, missing ones listed with a suggested label (LC-411).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { nameAudit } from '../../../../frontend/js/shared/a11y.js';
export default multi({
  id: 'accessible-names',
  code: 'B11-038',
  group: 'access11',
  order: 4138,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: with NVDA, JAWS, VoiceOver and TalkBack each control must be announced with a meaningful name; the page applies the suggested labels automatically and the list below must end empty.',
  closes: {
    'LC-411': [
      'K',
      'Accessible-name calculation, weak-name detection (placeholder only, “click here”) and label suggestions are built and tested; the check with real screen readers needs people and devices',
    ],
  },
  name: 'Accessible names for every control, with suggested labels',
  summary:
    'The page sends each control’s tag, role, text, label, alt, title and surrounding text. The server works out the name a screen reader would speak, lists controls with none or a weak one, and suggests a label from the control’s id or icon. The page applies the suggestion until the source is fixed.',
  actions: [
    sget(
      'Controls without a name',
      '/api/v1/b11/a11y/names',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'screen', label: 'Screen' },
          { key: 'missing', label: 'No name' },
          { key: 'weak', label: 'Weak name' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route(
      'POST',
      '/api/v1/b11/a11y/names',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => {
        const b = ctx.validate(r.body, { screen: 'str:1..80', nodes: 'arr:0..1500', byId: 'obj?' });
        const out = nameAudit(b.nodes, b.byId || {});
        const rows = T('name_audit');
        const cur = rows.find(x => x.screen === b.screen);
        const rec = {
          screen: b.screen,
          missing: out.missing.length,
          weak: out.weak.length,
          checked: out.checked,
          ts: Date.now(),
        };
        if (cur) rows.update(cur.id, rec);
        else rows.insert(rec);
        return { result: out };
      },
    );
    ctx.route('GET', '/api/v1/b11/a11y/names', { need: 'admin' }, () => ({
      result: {
        rows: T('name_audit')
          .all()
          .sort((a, b) => b.missing - a.missing),
      },
    }));
  },
});
