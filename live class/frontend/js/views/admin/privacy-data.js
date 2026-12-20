// Privacy and data rights: requests from people about their data, the lawful basis for each kind of data,
// how long each is kept, who exported what, and the papers an auditor asks for.
// Decisions that need two people (legal basis, transfers, retention) show who proposed and wait for a different administrator.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid, rowsTable, num } from '../../tools/kit.js';
import {
  checkList,
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  days,
  yesNo,
  save,
  live,
  row,
  warnNote,
  mb,
} from '../../tools/watch.js';

const BASES = [
  'consent',
  'contract',
  'legal obligation',
  'vital interests',
  'public task',
  'legitimate interests',
];
const list = v => (Array.isArray(v) ? v.join(', ') : v);
const dueWord = at => {
  const d = Math.ceil((at - Date.now()) / 86400000);
  return d < 0
    ? level('overdue', lt('{a} days late', { a: -d }))
    : level(d <= 5 ? 'due' : 'ok', lt('{a} days left', { a: d }));
};

// ---------- 1. Requests about people's data ----------
function requests() {
  const queue = live('/api/v1/privacy/requests', (r, box, reload) => {
    const open = (r.requests || []).filter(x => !/done|erased|rejected|closed/i.test(x.status));
    box.append(
      tiles([
        [lt('Open requests'), open.length],
        [lt('Overdue'), open.filter(x => x.dueAt < Date.now()).length],
        [lt('All requests'), (r.requests || []).length],
      ]),
    );
    box.append(
      grid(
        r.requests || [],
        [
          { label: lt('Person'), get: x => x.name },
          {
            label: lt('Asks for'),
            get: x =>
              ({
                erasure: lt('Their data to be erased'),
                access: lt('A copy of their data'),
                correction: lt('A correction'),
              })[x.kind] || x.kind,
          },
          { label: lt('Details'), get: x => x.details },
          { label: lt('Status'), get: x => x.status },
          {
            label: lt('Answer due'),
            get: x => (/done|erased|rejected|closed/i.test(x.status) ? '' : dueWord(x.dueAt)),
          },
          {
            label: '',
            get: x =>
              x.kind === 'erasure' && /approved/i.test(x.status)
                ? button(lt('Erase now'), { small: true, kind: 'danger', onclick: () => erase(x, reload) })
                : '',
          },
        ],
        { emptyText: lt('Nobody has asked about their data.') },
      ),
    );
    box.append(
      note(
        lt(
          'Approve or decline requests in Privacy and compliance. Once an erasure request is approved, the Erase now button appears here.',
        ),
      ),
    );
  });
  async function erase(x, reload) {
    const v = await formDialog({
      title: lt('Erase the data of {a}', { a: x.name }),
      text: lt(
        'This removes their personal details and cannot be undone. Records the college must keep by law stay, with the name removed. Type ERASE to confirm.',
      ),
      fields: [{ name: 'confirm', label: lt('Type ERASE'), required: true }],
      submitLabel: lt('Erase their data'),
      danger: true,
    });
    if (!v) return;
    await save(
      () => api.post('/api/v1/b6/privacy/erase', { requestId: x.id, confirm: v.confirm.trim() }),
      lt('Data erased'),
      reload,
    );
  }
  const sla = live('/api/v1/b3/auto/dsr-sla-clock/status', (r, box) => {
    box.append(
      grid(
        r.rows || r.items || [],
        [
          { label: lt('Kind'), get: x => x.kind },
          { label: lt('Status'), get: x => x.status },
          { label: lt('Days left'), get: x => x.daysLeft },
          { label: lt('State'), get: x => level(x.state) },
        ],
        { emptyText: lt('No request is waiting for an answer.') },
      ),
    );
  });
  const footprint = (() => {
    const out = h('div', { class: 'stack' });
    const who = h('input', {
      class: 'input',
      type: 'text',
      placeholder: lt('Account number of the person'),
      'aria-label': lt('Account number of the person'),
    });
    const find = async () => {
      try {
        const r = await api.get(
          '/api/v1/b5/governance/footprint?uid=' + encodeURIComponent(who.value.trim()),
        );
        out.replaceChildren(
          rowsTable(
            Array.isArray(r.rows)
              ? r.rows
              : Object.entries(r)
                  .filter(([, v]) => typeof v !== 'object')
                  .map(([k, v]) => ({ item: k, value: v })),
          ),
        );
      } catch (e) {
        out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    return card(
      lt('Everything held about one person'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Counts what the system holds about a person: messages, attendance, recordings they appear in and so on. Use it to answer “what do you have about me?”.',
          ),
        ),
        h('div', { class: 'row-actions' }, who, actionButton(lt('Look up'), find, { kind: 'primary' })),
        out,
      ),
    );
  })();
  const checks = [
    {
      id: 'dormant',
      title: lt('Accounts nobody has used for a long time'),
      why: lt('Data of people who have left should not be kept for ever.'),
      path: '/api/v1/b5/governance/dormant-accounts',
      filters: [{ name: 'days', label: lt('Idle at least (days)'), value: 60, min: 7, max: 1000 }],
      cols: [
        { label: lt('Account'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Last active'), get: r => (r.lastSeen ? whenAt(r.lastSeen) : lt('Never')) },
        { label: lt('Days idle'), get: r => r.daysIdle },
      ],
      good: lt('Every account has been used recently.'),
    },
    {
      id: 'pii',
      title: lt('Personal details written where they should not be'),
      why: lt('Phone numbers and emails typed into titles, notes or descriptions.'),
      path: '/api/v1/b5/governance/pii-metadata',
      cols: [
        { label: lt('Where'), get: r => r.where },
        { label: lt('Record'), get: r => r.title },
        { label: lt('Kind'), get: r => r.kind },
        { label: lt('Masked sample'), get: r => r.sample },
      ],
      good: lt('No personal details found in titles or notes.'),
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(lt('Requests from people about their data'), queue.el),
    card(lt('Answer deadlines'), sla.el),
    footprint,
    card(lt('Data that may no longer be needed'), checkList(checks).el),
  );
}

// ---------- 2. Lawful basis, transfers and monitoring ----------
function basisAndTransfers() {
  const basis = live('/api/v1/b12/legal-basis', (r, box, reload) => {
    const s = r.summary || {};
    box.append(
      tiles([
        [lt('Kinds of data'), s.categories],
        [lt('Assessed'), s.assessed],
        [lt('Waiting for a second approver'), s.awaiting],
        [lt('Review due'), s.reviewDue],
        [lt('Not assessed'), s.notAssessed],
      ]),
    );
    box.append(
      grid(r.board || [], [
        { label: lt('Kind of data'), get: x => x.category },
        { label: lt('Why we hold it'), get: x => x.purpose },
        { label: lt('Basis we state'), get: x => x.statedBasis },
        {
          label: lt('Assessment'),
          get: x =>
            level(
              /approved|assessed/i.test(x.status)
                ? 'ok'
                : /await|pending/i.test(x.status)
                  ? 'watch'
                  : 'missing',
              x.status,
            ),
        },
        { label: lt('Valid until'), get: x => (x.validUntil ? whenAt(x.validUntil) : '—') },
        {
          label: '',
          get: x =>
            row(
              button(/approved/i.test(x.status) ? lt('Write a new one') : lt('Write assessment'), {
                small: true,
                onclick: () => assess(x, reload),
              }),
              x.id && /await|pending/i.test(x.status)
                ? button(lt('Approve'), {
                    small: true,
                    kind: 'primary',
                    onclick: () =>
                      approve(
                        `/api/v1/b12/legal-basis/${x.id}/approve`,
                        lt('Approve this assessment?'),
                        reload,
                      ),
                  })
                : null,
              x.id && /await|pending/i.test(x.status)
                ? button(lt('Send back'), { small: true, onclick: () => sendBack(x, reload) })
                : null,
            ),
        },
      ]),
    );
  });
  async function assess(x, reload) {
    const v = await formDialog({
      title: lt('Lawful basis for “{a}”', { a: x.category }),
      text: lt('Write why the college may hold this data. A different administrator must approve it.'),
      fields: [
        {
          name: 'basis',
          label: lt('Basis ({a})', { a: BASES.join(', ') }),
          value: x.statedBasis || '',
          required: true,
        },
        {
          name: 'rationale',
          label: lt('Why this basis applies'),
          multiline: true,
          required: true,
          minLength: 20,
        },
        { name: 'necessity', label: lt('Why the data is needed (not just useful)'), multiline: true },
        { name: 'balance', label: lt('How people’s interests were weighed'), multiline: true },
        { name: 'childSafeguards', label: lt('What protects children’s data'), multiline: true },
      ],
      submitLabel: lt('Send for approval'),
    });
    if (!v) return;
    const body = { category: x.category, basis: v.basis, rationale: v.rationale };
    ['necessity', 'balance', 'childSafeguards'].forEach(k => {
      if ((v[k] || '').length >= 10) body[k] = v[k];
    });
    await save(() => api.post('/api/v1/b12/legal-basis', body), lt('Assessment sent for approval'), reload);
  }
  async function approve(path, title, reload) {
    if (
      !(await confirmDialog({
        title,
        text: lt('You cannot approve something you wrote yourself.'),
        confirmLabel: lt('Approve'),
      }))
    )
      return;
    await save(() => api.post(path, {}), lt('Approved'), reload);
  }
  async function sendBack(x, reload) {
    const v = await formDialog({
      title: lt('Send back “{a}”', { a: x.category }),
      fields: [
        { name: 'note', label: lt('What needs to change'), multiline: true, required: true, minLength: 5 },
      ],
      submitLabel: lt('Send back'),
    });
    if (v)
      await save(
        () => api.post(`/api/v1/b12/legal-basis/${x.id}/reject`, { note: v.note }),
        lt('Sent back'),
        reload,
      );
  }
  const transfers = live('/api/v1/b12/transfers', (r, box, reload) => {
    const s = r.summary || {};
    box.append(
      tiles([
        [lt('Outside services used'), s.hosts],
        [lt('Approved'), s.approved],
        [lt('Not assessed'), s.missing],
        [lt('Expired'), s.expired],
      ]),
    );
    if ((r.missing || []).length)
      box.append(warnNote(lt('No assessment yet for: {a}.', { a: r.missing.join(', ') })));
    box.append(
      grid(r.board || [], [
        { label: lt('Service'), get: x => x.host },
        { label: lt('Used for'), get: x => x.purpose },
        { label: lt('Country'), get: x => x.country },
        {
          label: lt('Status'),
          get: x =>
            level(
              /approved/i.test(x.status) ? 'ok' : /await|pending/i.test(x.status) ? 'watch' : 'missing',
              x.status,
            ),
        },
        { label: lt('Safeguard'), get: x => x.safeguard || '—' },
        { label: lt('Valid until'), get: x => (x.validUntil ? whenAt(x.validUntil) : '—') },
        {
          label: '',
          get: x =>
            row(
              button(lt('Write assessment'), { small: true, onclick: () => transfer(x, reload) }),
              x.id && /await|pending/i.test(x.status)
                ? button(lt('Approve'), {
                    small: true,
                    kind: 'primary',
                    onclick: () =>
                      approve(`/api/v1/b12/transfers/${x.id}/approve`, lt('Approve this transfer?'), reload),
                  })
                : null,
            ),
        },
      ]),
    );
  });
  async function transfer(x, reload) {
    const v = await formDialog({
      title: lt('Sending data to {a}', { a: x.host }),
      text: lt('Describe why it is safe to send personal data to this service, and where it ends up.'),
      fields: [
        {
          name: 'country',
          label: lt('Country where the data is held'),
          value: x.country || '',
          required: true,
        },
        { name: 'safeguard', label: lt('Safeguard (contract, adequacy decision, consent…)'), required: true },
        {
          name: 'evidence',
          label: lt('Where the proof is kept (document name or link)'),
          required: true,
          minLength: 10,
        },
        {
          name: 'risk',
          label: lt('What could go wrong and how it is limited'),
          multiline: true,
          required: true,
          minLength: 10,
        },
      ],
      submitLabel: lt('Send for approval'),
    });
    if (v)
      await save(
        () => api.post('/api/v1/b12/transfers', { host: x.host, purpose: x.purpose, ...v }),
        lt('Assessment sent for approval'),
        reload,
      );
  }
  const gate = live('/api/v1/b6/privacy/monitoring-gate', (r, box, reload) => {
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        r.open
          ? chip(lt('Monitoring features are allowed'), 'covered', 'check')
          : chip(lt('Monitoring features are off'), 'waiting', 'clock'),
      ),
    );
    box.append(
      note(
        lt(
          'Features that watch how students behave (focus loss, copy detection, proxy attendance) stay off until someone records that the impact assessment was done and approved.',
        ),
      ),
    );
    if (r.approval)
      box.append(
        tiles([
          [lt('Reference'), r.approval.reference],
          [lt('Approved by'), r.approval.approvedBy],
          [lt('Valid until'), whenAt(r.approval.until || r.approval.validUntil)],
        ]),
      );
    box.append(
      row(
        button(r.open ? lt('Record a new approval') : lt('Record approval'), {
          kind: 'primary',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Record the approval'),
              text: lt('Only after the impact assessment (see the checks below) has been signed off.'),
              fields: [
                { name: 'reference', label: lt('Document reference'), required: true, minLength: 3 },
                { name: 'approvedBy', label: lt('Approved by'), required: true, minLength: 3 },
                {
                  name: 'validDays',
                  label: lt('Valid for (days)'),
                  type: 'number',
                  value: 180,
                  min: 1,
                  max: 730,
                },
              ],
              submitLabel: lt('Record'),
            });
            if (v)
              await save(
                () =>
                  api.put('/api/v1/b6/privacy/monitoring-gate', {
                    reference: v.reference,
                    approvedBy: v.approvedBy,
                    validDays: Number(v.validDays),
                  }),
                lt('Approval recorded'),
                reload,
              );
          },
        }),
        r.open
          ? button(lt('Withdraw approval'), {
              kind: 'danger-outline',
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Withdraw the approval?'),
                    text: lt('Monitoring features switch off at once.'),
                    confirmLabel: lt('Withdraw'),
                    danger: true,
                  }))
                )
                  return;
                await save(
                  () => api.del('/api/v1/b6/privacy/monitoring-gate'),
                  lt('Approval withdrawn'),
                  reload,
                );
              },
            })
          : null,
      ),
    );
  });
  const consent = live('/api/v1/b11/privacy/consent-mode', (r, box, reload) => {
    const mode = r.result?.mode;
    box.append(
      note(
        mode === 'consent'
          ? lt(
              'Students are asked “may we record you?” and can say no. If they say no they join with camera and microphone off.',
            )
          : lt('Students are told the class is recorded and must acknowledge it.'),
      ),
    );
    box.append(
      row(
        button(mode === 'consent' ? lt('Switch to acknowledge only') : lt('Switch to asking for consent'), {
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Change how recording is explained?'),
                text: lt('Students will see the new wording the next time they join a class.'),
                confirmLabel: lt('Change'),
              }))
            )
              return;
            await save(
              () =>
                api.put('/api/v1/b11/privacy/consent-mode', {
                  mode: mode === 'consent' ? 'acknowledge' : 'consent',
                }),
              lt('Changed'),
              reload,
            );
          },
        }),
      ),
    );
  });
  const checks = [
    {
      id: 'gaps',
      title: lt('Kinds of data with no stated basis'),
      why: lt('Every kind of data needs a written lawful basis.'),
      path: '/api/v1/b6/privacy/legal-basis',
      cols: [
        { label: lt('Kind of data'), get: r => r.category },
        { label: lt('Basis stated'), get: r => r.basis },
        { label: lt('Finding'), get: r => r.finding },
      ],
      good: lt('Every kind of data has a stated basis.'),
    },
    {
      id: 'dpia',
      title: lt('Do we need an impact assessment?'),
      why: lt(
        'A data protection impact assessment is needed when certain features are on. Each line shows whether it applies and what question to answer.',
      ),
      path: '/api/v1/b6/privacy/dpia',
      count: r => (r.rows || []).filter(x => x.applies).length,
      countWord: n => lt('{a} apply', { a: n }),
      summary: r =>
        r.assessmentRequired
          ? lt('An assessment is required. {a}', { a: r.rule })
          : lt('No assessment is required at the moment. {a}', { a: r.rule }),
      cols: [
        { label: lt('Trigger'), get: r => r.trigger },
        { label: lt('Applies'), get: r => (r.applies ? level('watch', lt('Yes')) : lt('No')) },
        { label: lt('Evidence'), get: r => r.evidence },
        { label: lt('Question to answer'), get: r => r.question },
      ],
    },
    {
      id: 'outbound',
      title: lt('Where the system sends data'),
      why: lt('Every outside address the system talks to, and whether it is on the allowed list.'),
      path: '/api/v1/b6/privacy/outbound',
      count: r => r.flagged || 0,
      countWord: n => lt('{a} not allowed', { a: n }),
      cols: [
        { label: lt('Purpose'), get: r => r.purpose },
        { label: lt('Address'), get: r => r.host },
        {
          label: lt('Allowed'),
          get: r => level(r.allowed ? 'ok' : 'fail', r.allowed ? lt('Yes') : lt('No')),
        },
        { label: lt('Note'), get: r => r.note },
      ],
    },
    {
      id: 'regions',
      title: lt('Which country each address is in'),
      why: lt(
        'The system looks up where each outside address really is, so a service that moved abroad is noticed.',
      ),
      path: '/api/v1/b11/privacy/endpoints',
      rows: r => r.result?.rows || [],
      cols: [
        { label: lt('Purpose'), get: r => r.purpose },
        { label: lt('Address'), get: r => r.host },
        { label: lt('Numbers'), get: r => list(r.addresses) },
        { label: lt('Regions'), get: r => list(r.regions) },
        { label: lt('Allowed'), get: r => yesNo(r.allowed) },
      ],
      good: lt('No outside address has been looked up yet.'),
      tools: (res, reload) =>
        row(
          button(lt('Teach it a range of addresses'), {
            small: true,
            onclick: async () => {
              const v = await formDialog({
                title: lt('Add a range of addresses'),
                text: lt('Tell the system which region an address range belongs to.'),
                fields: [
                  { name: 'cidr', label: lt('Address range (for example 41.80.0.0/16)'), required: true },
                  { name: 'region', label: lt('Region or country'), required: true },
                ],
                submitLabel: lt('Add'),
              });
              if (v)
                await save(() => api.post('/api/v1/b11/privacy/region-table', v), lt('Range added'), reload);
            },
          }),
        ),
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(lt('Lawful basis for each kind of data'), basis.el),
    card(lt('Sending data to outside services'), transfers.el),
    card(lt('Behaviour monitoring'), gate.el),
    card(lt('How recording is explained to students'), consent.el),
    card(lt('Checks'), checkList(checks, { open: ['dpia'] }).el),
  );
}

// ---------- 3. Keeping and deleting ----------
function retention() {
  const decision = live('/api/v1/b12/retention', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('The audit record is kept at least'), days(x.floorDays)],
        [lt('Decision on file'), x.decision ? days(x.decision.days) : lt('None')],
        [lt('In force'), yesNo(x.enforced)],
      ]),
    );
    if (x.proposal)
      box.append(
        warnNote(
          lt('Proposed by {a}: keep for {b} days. “{c}” A different administrator must approve it.', {
            a: x.proposal.by || x.proposal.proposedBy,
            b: x.proposal.days,
            c: x.proposal.reason || '',
          }),
        ),
      );
    box.append(
      row(
        button(lt('Propose a period'), {
          onclick: async () => {
            const v = await formDialog({
              title: lt('How long must the audit record be kept?'),
              text: lt('The period is a legal decision. Write the rule it comes from.'),
              fields: [
                {
                  name: 'days',
                  label: lt('Days (at least 365)'),
                  type: 'number',
                  value: x.floorDays || 2555,
                  min: 365,
                  max: 36500,
                },
                { name: 'citation', label: lt('The law or rule'), required: true, minLength: 5 },
                {
                  name: 'reason',
                  label: lt('Why this period'),
                  multiline: true,
                  required: true,
                  minLength: 20,
                },
              ],
              submitLabel: lt('Send for approval'),
            });
            if (v)
              await save(
                () =>
                  api.post('/api/v1/b12/retention/propose', {
                    days: Number(v.days),
                    citation: v.citation,
                    reason: v.reason,
                  }),
                lt('Proposal sent for approval'),
                reload,
              );
          },
        }),
        x.proposal?.id
          ? button(lt('Approve the proposal'), {
              kind: 'primary',
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Approve this period?'),
                    text: lt('You cannot approve your own proposal.'),
                    confirmLabel: lt('Approve'),
                  }))
                )
                  return;
                await save(
                  () => api.post(`/api/v1/b12/retention/${x.proposal.id}/approve`, {}),
                  lt('Approved'),
                  reload,
                );
              },
            })
          : null,
      ),
    );
  });
  const floor = live('/api/v1/b6/admin/ledger-retention', (r, box, reload) => {
    box.append(
      tiles([
        [lt('Minimum keep (days)'), r.floorDays],
        [lt('Events in the record'), r.ledgerEvents],
        [lt('Older than the minimum'), r.olderThanFloor],
        [lt('Archive files'), r.segments],
      ]),
    );
    box.append(
      row(
        button(lt('Change the minimum'), {
          onclick: async () => {
            const v = await formDialog({
              title: lt('Minimum time to keep the audit record'),
              fields: [
                {
                  name: 'floorDays',
                  label: lt('Days'),
                  type: 'number',
                  value: r.floorDays,
                  min: 365,
                  max: 36500,
                },
              ],
              submitLabel: lt('Save'),
            });
            if (v)
              await save(
                () => api.put('/api/v1/b6/admin/ledger-retention', { floorDays: Number(v.floorDays) }),
                lt('Saved'),
                reload,
              );
          },
        }),
        r.olderThanFloor
          ? actionButton(lt('Move old events to an archive file'), async () => {
              if (
                !(await confirmDialog({
                  title: lt('Write an archive file?'),
                  text: lt(
                    'Events older than the minimum are written to a sealed archive file. They stay readable and verifiable.',
                  ),
                  confirmLabel: lt('Write archive'),
                }))
              )
                return;
              await save(
                () => api.post('/api/v1/b6/admin/ledger-retention/segment', {}),
                lt('Archive file written'),
                reload,
              );
            })
          : null,
      ),
    );
  });
  const KEYS = [
    ['recordings', lt('Recordings')],
    ['transcripts', lt('Transcripts')],
    ['chat', lt('Chat')],
    ['files', lt('Class files')],
    ['telemetry', lt('Connection readings')],
  ];
  const proposals = live('/api/v1/b6/privacy/retention-proposals', (r, box, reload) => {
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Proposed by'), get: x => x.by },
          {
            label: lt('Changes'),
            get: x =>
              x.changes && typeof x.changes === 'object'
                ? Object.entries(x.changes)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ')
                : x.changes,
          },
          { label: lt('Reason'), get: x => x.why },
          { label: lt('When'), get: x => whenAt(x.at) },
          {
            label: '',
            get: x =>
              row(
                button(lt('Approve'), {
                  small: true,
                  kind: 'primary',
                  onclick: () => decide(x, 'approve', reload),
                }),
                button(lt('Reject'), { small: true, onclick: () => decide(x, 'reject', reload) }),
              ),
          },
        ],
        { emptyText: lt('No change to the keeping times is waiting.') },
      ),
    );
    box.append(
      button(lt('Propose new keeping times'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('How many days to keep each kind of data'),
            text: lt('Leave a box empty to keep today’s value. A different administrator approves.'),
            fields: [
              ...KEYS.map(([k, label]) => ({
                name: k,
                label: lt('{a} (days)', { a: label }),
                type: 'number',
                min: 7,
                max: 3650,
              })),
              { name: 'why', label: lt('Why'), multiline: true, required: true, minLength: 10 },
            ],
            submitLabel: lt('Send for approval'),
          });
          if (!v) return;
          const body = { why: v.why };
          KEYS.forEach(([k]) => {
            if (v[k]) body[k] = Number(v[k]);
          });
          await save(
            () => api.post('/api/v1/b6/privacy/retention-proposals', body),
            lt('Proposal sent'),
            reload,
          );
        },
      }),
    );
  });
  async function decide(x, decision, reload) {
    if (
      !(await confirmDialog({
        title: decision === 'approve' ? lt('Approve these keeping times?') : lt('Reject this proposal?'),
        text: lt('The administrator who proposed it cannot approve it.'),
        confirmLabel: decision === 'approve' ? lt('Approve') : lt('Reject'),
      }))
    )
      return;
    await save(
      () => api.post(`/api/v1/b6/privacy/retention-proposals/${x.id}/decide`, { decision }),
      lt('Decision saved'),
      reload,
    );
  }
  const tiers = live('/api/v1/b6/storage/tiers', (r, box, reload) => {
    box.append(
      grid(r.rows || [], [
        { label: lt('Where'), get: x => x.tier },
        { label: lt('Recordings'), get: x => x.recordings },
        { label: lt('Size'), get: x => mb(x.mb) },
        { label: lt('Could move to cheaper storage'), get: x => x.candidates },
      ]),
    );
    if ((r.cold || []).length) box.append(rowsTable(r.cold));
  });
  const storageEst = (() => {
    const classes = num(lt('Classes a week'), { value: 40, min: 1, max: 5000 }),
      hours = num(lt('Hours each'), { value: 2, min: 0.5, max: 12, step: 0.5 });
    const recorded = num(lt('Share recorded (%)'), { value: 100, min: 0, max: 100 }),
      upload = num(lt('Files uploaded per class (MB)'), { value: 20, min: 0, max: 5000 });
    const out = h('div', { class: 'stack' });
    const go = async () => {
      try {
        const r = await api.get(
          `/api/v1/b6/docs/storage-estimate?classesPerWeek=${classes.value()}&hoursEach=${hours.value()}&recordedPct=${recorded.value()}&uploadMbPerClass=${upload.value()}`,
        );
        out.replaceChildren(
          tiles([
            [lt('Recordings'), `${r.recordingsGB} GB`],
            [lt('Class files'), `${r.filesGB} GB`],
            [lt('Audit record over 7 years'), `${r.ledgerGBFor7Years} GB`],
            [lt('Total'), `${r.totalGB} GB`],
          ]),
          note(r.note),
        );
      } catch (e) {
        out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    return card(
      lt('How much space will we need?'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Type what you expect and read the space for one year.')),
        h('div', { class: 'grid-2' }, classes.el, hours.el, recorded.el, upload.el),
        actionButton(lt('Work it out'), go, { kind: 'primary' }),
        out,
      ),
    );
  })();
  const checks = [
    {
      id: 'overdue',
      title: lt('Data kept longer than agreed'),
      why: lt('Recordings and other data from finished classes that are older than the keeping time.'),
      path: '/api/v1/b5/governance/retention-overdue',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Kind of data'), get: r => r.what },
        { label: lt('Items'), get: r => r.count },
        { label: lt('Days late'), get: r => r.daysLate },
      ],
      good: lt('Nothing is being kept longer than agreed.'),
    },
    {
      id: 'holds',
      title: lt('Legal holds that missed some recordings'),
      why: lt(
        'When a class is put on hold, none of its recordings may be deleted. These classes had some deleted anyway.',
      ),
      path: '/api/v1/b5/governance/hold-gaps',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Hold placed'), get: r => whenAt(r.placedAt) },
        { label: lt('Recordings'), get: r => r.recordings },
        { label: lt('Deleted'), get: r => r.disposed },
        { label: lt('Finding'), get: r => r.finding },
      ],
      good: lt('Every legal hold is intact.'),
    },
    {
      id: 'orphans',
      title: lt('Stored files that nothing points to'),
      why: lt(
        'Files on the disk that no recording or class file refers to. They waste space and may hold data nobody knows about.',
      ),
      path: '/api/v1/b6/storage/orphans',
      cols: [
        { label: lt('Kind'), get: r => r.kind },
        { label: lt('Path'), get: r => r.path },
        { label: lt('Size'), get: r => `${Math.round((r.bytes || 0) / 1024)} KB` },
      ],
      good: lt('Every stored file is in use.'),
      tools: (res, reload) =>
        (res.rows || []).length
          ? row(
              button(lt('Move them to quarantine'), {
                kind: 'danger-outline',
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: lt('Quarantine these files?'),
                      text: lt('They are moved aside, not deleted, so you can put them back.'),
                      confirmLabel: lt('Quarantine'),
                    }))
                  )
                    return;
                  await save(
                    () => api.post('/api/v1/b6/storage/orphans/quarantine', {}),
                    lt('Files moved to quarantine'),
                    reload,
                  );
                },
              }),
            )
          : null,
    },
  ];
  const archive = (() => {
    const id = h('input', {
      class: 'input',
      type: 'text',
      placeholder: lt('Recording number'),
      'aria-label': lt('Recording number'),
    });
    const rm = h('input', { type: 'checkbox', id: 'rm-orig' });
    return card(
      lt('Move a recording to cheaper storage'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Moves one recording to the archive store. Keep the original until you have checked the archived copy plays.',
          ),
        ),
        h(
          'div',
          { class: 'row-actions' },
          id,
          h(
            'label',
            { class: 'check-inline', for: 'rm-orig' },
            rm,
            ' ',
            lt('Delete the original afterwards'),
          ),
        ),
        row(
          actionButton(
            lt('Archive it'),
            async () => {
              if (!id.value.trim()) return;
              if (
                !(await confirmDialog({
                  title: lt('Archive this recording?'),
                  text: rm.checked ? lt('The original will be deleted.') : lt('The original stays.'),
                  confirmLabel: lt('Archive'),
                  danger: rm.checked,
                }))
              )
                return;
              await save(
                () =>
                  api.post('/api/v1/b6/storage/archive', {
                    recordingId: id.value.trim(),
                    removeOriginal: rm.checked,
                  }),
                lt('Recording archived'),
                tiers.reload,
              );
            },
            { kind: 'primary' },
          ),
          actionButton(lt('Bring it back'), () =>
            id.value.trim()
              ? save(
                  () => api.post('/api/v1/b6/storage/restore', { recordingId: id.value.trim() }),
                  lt('Recording restored'),
                  tiers.reload,
                )
              : null,
          ),
        ),
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('How long the audit record is kept'), h('div', { class: 'stack' }, decision.el, floor.el)),
    card(lt('How long each kind of data is kept'), proposals.el),
    card(lt('Where recordings are stored'), tiers.el),
    archive,
    storageEst,
    card(lt('Checks'), checkList(checks, { open: ['overdue'] }).el),
  );
}

// ---------- 4. Exports and approvals ----------
function exportsAndPlans() {
  const SCOPES = [
    ['attendance', lt('Attendance records')],
    ['users', lt('The list of people')],
    ['audit', lt('The audit record')],
    ['consents', lt('Recording consents')],
  ];
  const exp = live('/api/v1/b6/admin/exports', (r, box, reload) => {
    box.append(
      note(
        lt(
          'Exporting data needs two people: one asks, a different administrator approves. The file can be downloaded once.',
        ),
      ),
    );
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Data'), get: x => (SCOPES.find(s => s[0] === x.scope) || [0, x.scope])[1] },
          { label: lt('Asked by'), get: x => x.by },
          { label: lt('Purpose'), get: x => x.purpose },
          {
            label: lt('Status'),
            get: x =>
              level(
                /approved|ready/i.test(x.status) ? 'ok' : /download/i.test(x.status) ? 'ok' : 'watch',
                x.status,
              ),
          },
          {
            label: '',
            get: x =>
              row(
                /pending|requested|await/i.test(x.status)
                  ? button(lt('Approve'), {
                      small: true,
                      kind: 'primary',
                      onclick: async () => {
                        if (
                          !(await confirmDialog({
                            title: lt('Approve this export?'),
                            text: lt('You cannot approve your own request.'),
                            confirmLabel: lt('Approve'),
                          }))
                        )
                          return;
                        await save(
                          () => api.post(`/api/v1/b6/admin/exports/${x.id}/approve`, {}),
                          lt('Export approved'),
                          reload,
                        );
                      },
                    })
                  : null,
                /approved/i.test(x.status)
                  ? button(lt('Download once'), {
                      small: true,
                      onclick: () => window.open(`/api/v1/b6/admin/exports/${x.id}/download`, '_blank'),
                    })
                  : null,
              ),
          },
        ],
        { emptyText: lt('No export has been asked for.') },
      ),
    );
    box.append(
      button(lt('Ask for an export'), {
        kind: 'primary',
        onclick: async () => {
          const v = await formDialog({
            title: lt('Ask for an export'),
            text: lt('Choose the data and say why you need it. Types: attendance, users, audit, consents.'),
            fields: [
              {
                name: 'scope',
                label: lt('Which data (attendance, users, audit, consents)'),
                value: 'attendance',
                required: true,
              },
              {
                name: 'purpose',
                label: lt('Why you need it'),
                multiline: true,
                required: true,
                minLength: 10,
              },
            ],
            submitLabel: lt('Ask'),
          });
          if (v) await save(() => api.post('/api/v1/b6/admin/exports', v), lt('Export requested'), reload);
        },
      }),
    );
  });
  const maint = live('/api/v1/b6/admin/maintenance', (r, box, reload) => {
    if (r.window)
      box.append(
        warnNote(
          lt('Maintenance is planned from {a} to {b}: {c}', {
            a: whenAt(r.window.from),
            b: whenAt(r.window.to),
            c: r.window.reason,
          }),
        ),
      );
    else box.append(note(lt('No maintenance is planned.')));
    box.append(
      grid(
        r.affected || [],
        [
          { label: lt('Class that falls in it'), get: x => x.title },
          { label: lt('Starts'), get: x => whenAt(x.start) },
          { label: lt('People'), get: x => x.members },
        ],
        { emptyText: lt('No class falls inside the window.') },
      ),
    );
    box.append(
      row(
        button(r.window ? lt('Change the window') : lt('Plan maintenance'), {
          kind: 'primary',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Plan maintenance'),
              text: lt('Classes in this window are listed so trainers can be told in advance.'),
              fields: [
                { name: 'from', label: lt('From'), type: 'datetime-local', required: true },
                { name: 'to', label: lt('Until'), type: 'datetime-local', required: true },
                { name: 'reason', label: lt('Reason'), required: true, minLength: 3 },
              ],
              submitLabel: lt('Plan it'),
            });
            if (v)
              await save(
                () =>
                  api.put('/api/v1/b6/admin/maintenance', {
                    from: new Date(v.from).toISOString(),
                    to: new Date(v.to).toISOString(),
                    reason: v.reason,
                  }),
                lt('Maintenance planned'),
                reload,
              );
          },
        }),
        r.window
          ? button(lt('Cancel it'), {
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Cancel the maintenance window?'),
                    text: '',
                    confirmLabel: lt('Cancel it'),
                  }))
                )
                  return;
                await save(() => api.del('/api/v1/b6/admin/maintenance'), lt('Cancelled'), reload);
              },
            })
          : null,
      ),
    );
  });
  const NAMES = {
    portalUrl: lt('College portal'),
    passbackUrl: lt('Where results are sent back'),
    rosterUrl: lt('Where class lists come from'),
  };
  const endpoints = live('/api/v1/b6/admin/endpoints', (r, box, reload) => {
    box.append(
      grid(r.rows || [], [
        { label: lt('Connection'), get: x => NAMES[x.name] || x.name },
        { label: lt('Address'), get: x => x.url || lt('Not set') },
        {
          label: lt('Safe'),
          get: x => (x.ok == null ? '—' : level(x.ok ? 'ok' : 'fail', x.ok ? lt('Yes') : lt('No'))),
        },
        { label: lt('Findings'), get: x => x.findings },
        { label: lt('Answered in'), get: x => (x.ms == null ? '—' : `${x.ms} ms`) },
        {
          label: '',
          get: x =>
            button(lt('Change'), {
              small: true,
              onclick: async () => {
                const v = await formDialog({
                  title: lt('Address for “{a}”', { a: NAMES[x.name] || x.name }),
                  text: lt(
                    'The address is checked before it is saved. Addresses inside the college network are refused unless you allow them.',
                  ),
                  fields: [
                    {
                      name: 'url',
                      label: lt('Address'),
                      value: x.url || '',
                      required: true,
                      placeholder: 'https://',
                    },
                    {
                      name: 'allowPrivate',
                      label: lt('Allow an address inside the college network (yes or no)'),
                      value: 'no',
                    },
                  ],
                  submitLabel: lt('Check and save'),
                });
                if (v)
                  await save(
                    () =>
                      api.put('/api/v1/b6/admin/endpoints', {
                        name: x.name,
                        url: v.url,
                        allowPrivate: /^y/i.test(v.allowPrivate || ''),
                      }),
                    lt('Address saved'),
                    reload,
                  );
              },
            }),
        },
      ]),
    );
  });
  const breach = (() => {
    const inc = h('input', {
      class: 'input',
      type: 'text',
      placeholder: lt('Incident number'),
      'aria-label': lt('Incident number'),
    });
    const out = h('div', { class: 'stack' });
    return card(
      lt('Report a data breach'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'If personal data may have been exposed, the regulator must be told within 72 hours. Enter the incident number to prepare the report.',
          ),
        ),
        h(
          'div',
          { class: 'row-actions' },
          inc,
          actionButton(
            lt('Prepare the report'),
            async () => {
              const res = await save(
                () => api.get('/api/v1/b11/privacy/breach-package/' + encodeURIComponent(inc.value.trim())),
                lt('Report prepared'),
              );
              if (!res) return;
              out.replaceChildren(
                h('pre', { class: 'plain-pre', tabindex: '0' }, JSON.stringify(res.result || res, null, 2)),
                button(lt('Send to the regulator’s mailbox'), {
                  kind: 'danger',
                  onclick: async () => {
                    if (
                      !(await confirmDialog({
                        title: lt('Send the report?'),
                        text: lt('This goes to the regulator. It cannot be recalled.'),
                        confirmLabel: lt('Send'),
                        danger: true,
                      }))
                    )
                      return;
                    await save(
                      () =>
                        api.post(
                          `/api/v1/b11/privacy/breach-package/${encodeURIComponent(inc.value.trim())}/send`,
                          {},
                        ),
                      lt('Report sent'),
                    );
                  },
                }),
              );
            },
            { kind: 'primary' },
          ),
        ),
        out,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('Data exports'), exp.el),
    card(lt('Planned maintenance'), maint.el),
    card(lt('Connections to other systems'), endpoints.el),
    breach,
  );
}

// ---------- 5. Who saw what ----------
function whoSawWhat() {
  const checks = [
    {
      id: 'summary',
      title: lt('What has been happening, in numbers'),
      why: lt('The audit record counted by kind of event and by who did it.'),
      path: '/api/v1/b5/governance/audit-summary',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 7, min: 1, max: 90 }],
      count: () => 0,
      body: (r, el) => {
        el.append(
          tiles([
            [lt('Events'), r.total],
            [lt('Days'), r.days],
          ]),
        );
        el.append(
          h('h3', {}, lt('Kinds of event')),
          grid((r.rows || []).slice(0, 40), [
            { label: lt('Event'), get: x => x.type },
            { label: lt('Done by'), get: x => x.role },
            { label: lt('Times'), get: x => x.count },
          ]),
        );
        el.append(
          h('h3', {}, lt('Most active people')),
          grid(r.topActors || [], [
            { label: lt('Person'), get: x => x.name },
            { label: lt('Events'), get: x => x.count },
          ]),
        );
      },
    },
    {
      id: 'rec-access',
      title: lt('Who watched or downloaded recordings'),
      why: lt('Recordings show children and adults. Many downloads by one person need a reason.'),
      path: '/api/v1/b5/governance/recording-access',
      filters: [
        { name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 },
        { name: 'dl', label: lt('Flag from (downloads)'), value: 3, min: 1, max: 100 },
      ],
      count: r => r.flagged || 0,
      countWord: n => lt('{a} flagged', { a: n }),
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Views'), get: r => r.views },
        { label: lt('Downloads'), get: r => r.downloads },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('Flags'), get: r => list(r.flags) },
      ],
      good: lt('Nobody has watched a recording in this period.'),
    },
    {
      id: 'grants',
      title: lt('Requests for access that need a look'),
      why: lt('People who asked to be added to a class: old requests, or requests that do not make sense.'),
      path: '/api/v1/b4/governance/access-review',
      rows: r => r.items || [],
      cols: [
        { label: lt('Asked by'), get: r => r.who },
        { label: lt('Class'), get: r => r.klass },
        { label: lt('Status'), get: r => r.status },
        { label: lt('Issue'), get: r => r.issue },
        { label: lt('Waiting (hours)'), get: r => r.ageH },
      ],
      good: lt('No access request needs a look.'),
    },
    {
      id: 'conflicts',
      title: lt('People with two roles in the same class'),
      why: lt('A trainer who is also a student in the same class, for instance, can mark their own work.'),
      path: '/api/v1/b4/governance/role-conflicts',
      rows: r => r.findings || [],
      cols: [
        { label: lt('Class'), get: r => r.klass },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Person'), get: r => r.person },
        { label: lt('Rule broken'), get: r => r.rule },
      ],
      good: lt('Nobody has two conflicting roles.'),
    },
    {
      id: 'coverage',
      title: lt('Classes with missing records'),
      why: lt('Finished classes whose audit record lacks an expected event, such as the end of class.'),
      path: '/api/v1/b4/governance/audit-coverage',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 14, min: 1, max: 90 }],
      rows: r => r.gaps || [],
      summary: r => lt('{a} classes checked.', { a: r.checked }),
      cols: [
        { label: lt('Class'), get: r => r.klass },
        { label: lt('Ended'), get: r => whenAt(r.endedAt) },
        { label: lt('Missing'), get: r => list(r.missing) },
      ],
      good: lt('Every finished class has a complete record.'),
    },
    {
      id: 'drift',
      title: lt('Classes that differ from the college standard'),
      why: lt(
        'Settings where some classes deviate from the college default, such as recording off or chat open.',
      ),
      path: '/api/v1/b4/governance/policy-drift',
      rows: r => r.settings || [],
      summary: r => lt('{a} classes looked at.', { a: r.totalClasses }),
      cols: [
        { label: lt('Setting'), get: r => r.setting },
        { label: lt('College standard'), get: r => String(r.default) },
        { label: lt('Classes that differ'), get: r => r.classes },
      ],
      good: lt('Every class follows the college standard.'),
    },
  ];
  return checkList(checks, { open: ['summary'] }).el;
}

// ---------- 6. For auditors ----------
function forAuditors() {
  const checks = [
    {
      id: 'threats',
      title: lt('Threats and what stops them'),
      why: lt('A list of what could go wrong, with the protection for each. Auditors ask for this first.'),
      path: '/api/v1/b6/docs/threats',
      count: r => (r.rows || []).filter(x => !x.active).length,
      countWord: n => lt('{a} protections not active', { a: n }),
      cols: [
        { label: lt('Id'), get: r => r.id },
        { label: lt('Kind'), get: r => r.stride },
        { label: lt('Threat'), get: r => r.threat },
        { label: lt('Protection'), get: r => r.control },
        { label: lt('Active'), get: r => yesNo(r.active) },
      ],
    },
    {
      id: 'entities',
      title: lt('What data the system holds'),
      why: lt('Each table of data, how many rows it has, and how it connects to the others.'),
      path: '/api/v1/b6/docs/entities',
      count: () => 0,
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Rows'), get: r => r.rows },
        { label: lt('Fields'), get: r => list(r.fields) },
        { label: lt('Links to'), get: r => list(r.links) },
      ],
      limit: 60,
    },
    {
      id: 'unfinished',
      title: lt('What is not finished'),
      why: lt(
        'Features that are only partly built or depend on something outside, so nobody is told they are complete when they are not.',
      ),
      path: '/api/v1/b6/docs/unfinished',
      cols: [
        { label: lt('Item'), get: r => r.name },
        { label: lt('State'), get: r => r.status },
        { label: lt('What is outstanding'), get: r => r.what },
      ],
      good: lt('Nothing is marked unfinished.'),
      limit: 80,
    },
    {
      id: 'env',
      title: lt('Settings the system reads'),
      why: lt('Every setting name, its default and whether it holds a secret.'),
      path: '/api/v1/b6/docs/env-spec',
      count: () => 0,
      cols: [
        { label: lt('Setting'), get: r => r.name },
        { label: lt('Default'), get: r => (r.secret ? lt('(secret)') : r.default) },
        { label: lt('Secret'), get: r => yesNo(r.secret) },
        { label: lt('Read in'), get: r => list(r.files) },
      ],
      limit: 80,
    },
    {
      id: 'roles',
      title: lt('Who may call what'),
      why: lt('Every page of the system and who is allowed to use it.'),
      path: '/api/v1/b6/docs/route-roles',
      filters: [],
      count: () => 0,
      cols: [
        { label: lt('Method'), get: r => r.method },
        { label: lt('Page'), get: r => r.path },
        { label: lt('Needs'), get: r => r.need },
        { label: lt('Roles'), get: r => list(r.roles) },
        { label: lt('Public'), get: r => yesNo(r.public) },
      ],
      limit: 80,
    },
    {
      id: 'arch',
      title: lt('How the system fits together'),
      why: lt('A diagram of the parts, ready to paste into a document.'),
      path: '/api/v1/b6/docs/architecture',
      count: () => 0,
      body: (r, el) =>
        el.append(
          tiles([
            [lt('Parts'), r.services],
            [lt('Pages'), r.routes],
            [lt('Groups'), r.groups],
          ]),
          h('pre', { class: 'plain-pre', tabindex: '0' }, r.mermaid || ''),
        ),
    },
  ];
  const trace = (() => {
    const q = h('input', {
      class: 'input',
      type: 'search',
      placeholder: lt('Search by code or name'),
      'aria-label': lt('Search by code or name'),
    });
    const out = h('div', { class: 'stack' });
    const go = async () => {
      try {
        const r = await api.get('/api/v1/b6/docs/traceability?q=' + encodeURIComponent(q.value.trim()));
        out.replaceChildren(
          grid((r.rows || []).slice(0, 80), [
            { label: lt('Code'), get: x => x.code },
            { label: lt('State'), get: x => x.status },
            { label: lt('Where'), get: x => x.service },
            { label: lt('Note'), get: x => x.note },
          ]),
        );
      } catch (e) {
        out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    return card(
      lt('From requirement to program'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Find a requirement and see which part of the program covers it.')),
        h('div', { class: 'row-actions' }, q, actionButton(lt('Search'), go, { kind: 'primary' })),
        out,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('Papers an auditor asks for'), checkList(checks, { open: ['threats'] }).el),
    trace,
  );
}

export default async function privacyData(ctx) {
  const { root } = ctx;
  root.append(
    note(
      lt(
        'Requests about people’s data, lawful basis, keeping times, exports and the papers an auditor asks for.',
      ),
    ),
  );
  sectioned(
    root,
    ctx,
    [
      { id: 'requests', label: lt('Requests'), build: () => requests() },
      { id: 'basis', label: lt('Lawful basis'), build: () => basisAndTransfers() },
      { id: 'keep', label: lt('Keeping and deleting'), build: () => retention() },
      { id: 'exports', label: lt('Exports and plans'), build: () => exportsAndPlans() },
      { id: 'seen', label: lt('Who saw what'), build: () => whoSawWhat() },
      { id: 'auditors', label: lt('For auditors'), build: () => forAuditors() },
    ],
    { label: lt('Privacy sections'), idPrefix: 'prv' },
  );
}
