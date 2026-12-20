// College portal link: is the system talking to the college’s student system properly, is single sign-on set up right,
// and can a student who should be in a class actually get in? Each part shows its state first and a button second.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid, lookup } from '../../tools/kit.js';
import {
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  yesNo,
  save,
  live,
  row,
  warnNote,
} from '../../tools/watch.js';

const passFail = ok => level(ok ? 'ok' : 'fail', ok ? lt('Passed') : lt('Did not pass'));
const checks = rows =>
  grid(
    rows,
    [
      { label: lt('Result'), get: r => passFail(r.ok) },
      { label: lt('Check'), get: r => r.name },
      { label: lt('Detail'), get: r => r.detail },
    ],
    { emptyText: lt('Nothing was checked.') },
  );

// ---------- 1. The connection ----------
function connection() {
  const breaker = live('/api/v1/b7/portal/breaker', (r, box, reload) => {
    const open = r.state !== 'closed';
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        open
          ? chip(lt('Calls to the portal are paused'), 'problem', 'alert')
          : chip(lt('Calls to the portal are flowing'), 'covered', 'check'),
        h('span', { class: 'muted' }, lt('State: {a}', { a: r.state })),
      ),
      tiles([
        [lt('Calls made'), r.calls],
        [lt('Failures in a row'), r.fails],
        [lt('Pause after'), r.config?.failures],
        [lt('Pause lasts'), lt('{a} seconds', { a: r.config?.coolDownSec })],
        [lt('Times it paused'), r.trips],
        [lt('Answers from memory'), r.stale + r.cached],
      ]),
    );
    if (r.lastError) box.append(warnNote(lt('Last problem: {a}', { a: r.lastError })));
    if (open)
      box.append(
        note(
          lt('While calls are paused, class lists come from the last good copy. Students can still join.'),
        ),
      );
    box.append(
      row(
        button(lt('Resume calls now'), {
          disabled: !open,
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Resume calls to the portal?'),
                text: lt('Do this only once you have checked the portal is working again.'),
                confirmLabel: lt('Resume'),
              }))
            )
              return;
            await save(() => api.post('/api/v1/b7/portal/breaker/reset', {}), lt('Calls resumed'), reload);
          },
        }),
      ),
    );
  });
  const contract = (() => {
    const out = h('div', { class: 'stack' });
    const show = r =>
      out.replaceChildren(
        r.result?.passed != null
          ? tiles([
              [lt('Passed'), r.result.passed],
              [lt('Did not pass'), r.result.failed],
            ])
          : null,
        checks(r.rows || r.result?.rows || []),
      );
    const contractTest = actionButton(lt('Check the portal against its agreement'), async () => {
      const v = await formDialog({
        title: lt('Check the portal against its agreement'),
        text: lt(
          'Calls each page the portal must offer and checks the answers have the right shape. Leave the address empty to use the one set up for this college. It only reads.',
        ),
        fields: [
          { name: 'url', label: lt('Portal address (optional)'), placeholder: 'https://' },
          { name: 'key', label: lt('Access key (optional)') },
        ],
        submitLabel: lt('Run the check'),
      });
      if (!v) return;
      const body = {};
      if (v.url) body.url = v.url;
      if (v.key) body.key = v.key;
      const r = await save(() => api.post('/api/v1/b11/portal/contract-suite', body), lt('Finished'));
      if (r) show(r);
    });
    const realTest = actionButton(lt('Test the real portal'), async () => {
      if (
        !(await confirmDialog({
          title: lt('Test the real portal?'),
          text: lt('It reads a few records from the real portal. No student data is changed.'),
          confirmLabel: lt('Run'),
        }))
      )
        return;
      const r = await save(() => api.post('/api/v1/b11/portal/live-verify', {}), lt('Finished'));
      if (r) show(r);
    });
    return card(
      lt('Does the portal answer correctly?'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Both checks only read. They show whether the portal still answers the way this system expects.',
          ),
        ),
        row(contractTest, realTest),
        out,
      ),
    );
  })();
  const inbound = live('/api/v1/b7/portal/inbound', (r, box) => {
    box.append(
      r.configured
        ? note(
            lt('The portal sends us changes (new students, withdrawn students) and each one is listed here.'),
          )
        : warnNote(lt('The portal is not set up to send changes yet.')),
    );
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Received'), get: x => whenAt(x.at) },
          { label: lt('Kind'), get: x => x.type },
          { label: lt('Id'), get: x => x.eventId },
          { label: lt('What we did'), get: x => x.outcome },
        ],
        { emptyText: lt('No changes have arrived from the portal yet.') },
      ),
    );
    box.append(
      actionButton(lt('Send myself a signed test'), async () => {
        const res = await save(() => api.post('/api/v1/b11/portal/events/ping', {}), lt('Test sent'));
        if (res)
          box.append(
            note(lt('The test was accepted: {a}', { a: JSON.stringify(res.result || res).slice(0, 160) })),
          );
      }),
    );
  });
  const writeback = live('/api/v1/b11/portal/timetable-writeback', (r, box) => {
    const x = r.result || {};
    box.append(
      x.enabled
        ? chip(lt('Timetable changes are sent back to the portal'), 'covered', 'check')
        : chip(lt('Timetable changes stay here'), 'neutral', 'info'),
    );
    box.append(tiles(Object.entries(x.byState || {}).map(([k, v]) => [k, v])));
    box.append(
      grid(
        x.last || [],
        [
          { label: lt('When'), get: z => whenAt(z.at || z.ts) },
          { label: lt('Class'), get: z => z.title || z.sessionId },
          { label: lt('State'), get: z => z.state },
          { label: lt('Detail'), get: z => z.detail || z.error },
        ],
        { emptyText: lt('Nothing has been sent back.') },
      ),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('Is the portal reachable?'), breaker.el),
    contract,
    card(lt('Changes from the portal'), inbound.el),
    card(lt('Timetable sent back to the portal'), writeback.el),
  );
}

// ---------- 2. Sign-in ----------
function signIn() {
  const provider = live('/api/v1/b7/portal/jwks', (r, box, reload) => {
    box.append(
      r.configured
        ? chip(lt('Single sign-in is set up'), 'covered', 'check')
        : chip(lt('Single sign-in is not set up'), 'waiting', 'clock'),
    );
    box.append(
      tiles([
        [lt('Provider'), r.issuer || '—'],
        [lt('Keys held'), (r.keyIds || []).length],
        [lt('Keys fetched'), whenAt(r.fetchedAt)],
        [lt('Keys expire'), whenAt(r.expiresAt)],
        [lt('Times refreshed'), r.refreshes],
      ]),
    );
    if (r.lastError) box.append(warnNote(lt('Last problem: {a}', { a: r.lastError })));
    box.append(
      row(
        button(r.configured ? lt('Change the provider') : lt('Set up the provider'), {
          kind: 'primary',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Single sign-in provider'),
              text: lt(
                'From your college’s identity system. The provider signs each sign-in, and the signing keys let this system check the signature.',
              ),
              fields: [
                {
                  name: 'issuer',
                  label: lt('Provider address (issuer)'),
                  required: true,
                  value: r.issuer || '',
                },
                { name: 'clientId', label: lt('Client id'), required: true },
                {
                  name: 'jwks',
                  label: lt('Signing keys (the JWKS text your identity system publishes)'),
                  required: true,
                  multiline: true,
                  minLength: 10,
                  hint: lt('Starts with {"keys":[…]}.'),
                },
              ],
              submitLabel: lt('Save provider'),
            });
            if (v) await save(() => api.put('/api/v1/b6/sso/provider', v), lt('Provider saved'), reload);
          },
        }),
        actionButton(lt('Fetch the keys again'), () =>
          save(() => api.post('/api/v1/b7/portal/jwks/refresh', {}), lt('Keys refreshed'), reload),
        ),
      ),
    );
  });
  const verify = (() => {
    const token = h('textarea', {
      class: 'input',
      rows: 4,
      placeholder: lt('Paste a sign-in token'),
      'aria-label': lt('Sign-in token'),
    });
    const out = h('div', { class: 'stack' });
    return card(
      lt('Does a token check out?'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Paste a token your identity system issued. The system checks its signature and expiry and shows what it says about the person. The token is not stored.',
          ),
        ),
        token,
        actionButton(
          lt('Check the token'),
          async () => {
            const r = await save(
              () => api.post('/api/v1/b6/sso/verify', { token: token.value.trim() }),
              lt('Checked'),
            );
            if (r)
              out.replaceChildren(
                tiles(
                  Object.entries(r.claims || r.result || r)
                    .filter(([, v]) => typeof v !== 'object')
                    .slice(0, 8)
                    .map(([k, v]) => [k, String(v)]),
                ),
              );
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  })();
  const mapping = live('/api/v1/b6/sso/mapping', (r, box, reload) => {
    box.append(
      note(lt('Which part of the sign-in token holds the college id, the name, the roles and the cohorts.')),
    );
    box.append(
      grid(
        [
          { what: lt('College id'), from: r.externalId },
          { what: lt('Name'), from: r.name },
          { what: lt('Roles'), from: r.roles },
          { what: lt('Cohorts'), from: r.cohorts },
        ],
        [
          { label: lt('We need'), get: x => x.what },
          { label: lt('Taken from'), get: x => x.from },
        ],
      ),
    );
    box.append(
      h('h3', {}, lt('How roles in the token become roles here')),
      grid(
        Object.entries(r.roleMap || {}).map(([k, v]) => ({ k, v })),
        [
          { label: lt('In the token'), get: x => x.k },
          { label: lt('Here'), get: x => x.v },
        ],
        { emptyText: lt('No role translations yet.') },
      ),
    );
    box.append(
      row(
        button(lt('Change the mapping'), {
          onclick: async () => {
            const v = await formDialog({
              title: lt('Token mapping'),
              text: lt(
                'Write role translations as token=here, separated by commas, for example Lecturer=trainer, Registrar=admin.',
              ),
              fields: [
                { name: 'externalId', label: lt('College id comes from'), value: r.externalId },
                { name: 'name', label: lt('Name comes from'), value: r.name },
                { name: 'roles', label: lt('Roles come from'), value: r.roles },
                { name: 'cohorts', label: lt('Cohorts come from'), value: r.cohorts },
                {
                  name: 'roleMap',
                  label: lt('Role translations'),
                  value: Object.entries(r.roleMap || {})
                    .map(([k, x]) => `${k}=${x}`)
                    .join(', '),
                },
              ],
              submitLabel: lt('Save mapping'),
            });
            if (!v) return;
            const roleMap = Object.fromEntries(
              (v.roleMap || '')
                .split(',')
                .map(p => p.split('=').map(s => s.trim()))
                .filter(p => p[0] && p[1]),
            );
            await save(
              () =>
                api.put('/api/v1/b6/sso/mapping', {
                  externalId: v.externalId,
                  name: v.name,
                  roles: v.roles,
                  cohorts: v.cohorts,
                  roleMap: JSON.stringify(roleMap),
                }),
              lt('Mapping saved'),
              reload,
            );
          },
        }),
      ),
    );
  });
  const dry = (() => {
    const claims = h('textarea', {
      class: 'input',
      rows: 5,
      placeholder: '{"sub":"S123","name":"Amina","roles":["Student"],"groups":["C2026-ICT"]}',
      'aria-label': lt('What the token says'),
    });
    const out = h('div', { class: 'stack' });
    return card(
      lt('Try the mapping on an example'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Paste what a token says, as JSON, and see who the system would make of it. Nothing is created.',
          ),
        ),
        claims,
        actionButton(
          lt('Try it'),
          async () => {
            const r = await save(
              () => api.post('/api/v1/b6/sso/mapping/dry-run', { claims: claims.value }),
              lt('Tried'),
            );
            if (r)
              out.replaceChildren(
                tiles(
                  Object.entries(r.result || r)
                    .filter(([, v]) => typeof v !== 'object')
                    .map(([k, v]) => [k, String(v)]),
                ),
                r.result?.cohorts || r.cohorts
                  ? note(lt('Cohorts: {a}', { a: (r.result?.cohorts || r.cohorts).join(', ') }))
                  : null,
              );
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('Single sign-in provider'), provider.el),
    verify,
    card(lt('Token mapping'), mapping.el),
    dry,
  );
}

// ---------- 3. Who can get in ----------
function membership() {
  const cohort = h(
    'select',
    { class: 'select', 'aria-label': lt('Cohort') },
    h('option', { value: '' }, lt('Choose a cohort')),
  );
  lookup('cohorts').then(items =>
    items.forEach(i => cohort.append(h('option', { value: i.value }, i.label))),
  );
  const out = h('div', { class: 'stack' });
  const eligible = card(
    lt('Students the portal says may not attend'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'The portal holds fee and registration status. A student who is not eligible cannot join. This lists them and why, so the registry can help.',
        ),
      ),
      h(
        'div',
        { class: 'row-actions' },
        cohort,
        actionButton(
          lt('Show them'),
          async () => {
            if (!cohort.value) return;
            try {
              const r = await api.get(
                '/api/v1/b11/portal/eligibility?cohortId=' + encodeURIComponent(cohort.value),
              );
              out.replaceChildren(
                grid(
                  r.result?.rows || [],
                  [
                    { label: lt('Student'), get: x => x.name },
                    { label: lt('Reason'), get: x => x.reason },
                  ],
                  { emptyText: lt('Every student in this cohort is eligible.') },
                ),
              );
            } catch (e) {
              out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
            }
          },
          { kind: 'primary' },
        ),
      ),
      out,
    ),
  );
  const assign = live('/api/v1/b11/portal/assignment-check', (r, box) => {
    box.append(
      note(lt('Classes whose trainer here does not match who the portal says teaches that cohort.')),
    );
    box.append(
      grid(
        r.result?.rows || [],
        [
          { label: lt('Class'), get: x => x.title },
          { label: lt('Cohort'), get: x => x.cohortId },
          { label: lt('Trainer here'), get: x => x.trainer },
          { label: lt('Role in the portal'), get: x => x.role },
        ],
        { emptyText: lt('Every class matches the portal.') },
      ),
    );
  });
  const remap = (() => {
    const from = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'C2025-ICT',
      'aria-label': lt('Old cohort code'),
    });
    const to = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'C2026-ICT',
      'aria-label': lt('New cohort code'),
    });
    const res = h('div', { class: 'stack' });
    const go = apply => async () => {
      if (!from.value.trim() || !to.value.trim()) return;
      if (
        apply &&
        !(await confirmDialog({
          title: lt('Rename the cohort everywhere?'),
          text: lt(
            'Classes, attendance and results move to the new code. It is written to the audit record.',
          ),
          confirmLabel: lt('Rename'),
        }))
      )
        return;
      const r = await save(
        () =>
          api.post('/api/v1/b7/portal/cohort-remap', { from: from.value.trim(), to: to.value.trim(), apply }),
        apply ? lt('Cohort renamed') : lt('Preview ready'),
      );
      if (r)
        res.replaceChildren(
          tiles(
            Object.entries(r.result || r)
              .filter(([, v]) => typeof v !== 'object')
              .map(([k, v]) => [k, String(v)]),
          ),
        );
    };
    return card(
      lt('The portal renamed a cohort'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'When the portal changes a cohort’s code, rename it here so classes and history follow. Preview first.',
          ),
        ),
        h(
          'div',
          { class: 'grid-2' },
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Old code')), from),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('New code')), to),
        ),
        row(
          actionButton(lt('Preview'), go(false)),
          actionButton(lt('Rename'), go(true), { kind: 'primary' }),
        ),
        res,
      ),
    );
  })();
  return h('div', { class: 'stack' }, eligible, card(lt('Trainer assignments'), assign.el), remap);
}

export default async function portalLink(ctx) {
  const { root } = ctx;
  root.append(note(lt('The link between this system and the college’s student system.')));
  sectioned(
    root,
    ctx,
    [
      { id: 'conn', label: lt('The connection'), build: () => connection() },
      { id: 'sso', label: lt('Single sign-in'), build: () => signIn() },
      { id: 'who', label: lt('Who can get in'), build: () => membership() },
    ],
    { label: lt('Portal sections'), idPrefix: 'pl' },
  );
}
