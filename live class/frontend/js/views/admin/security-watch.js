// Security watch: who is signing in, what administrators have done, which files and code look risky, how the
// network and certificates stand, and whether the keys and the evidence trail are in order.
// Column names below are the ones the server really sends (checked against the services, not guessed).
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { button, actionButton } from '../../ui/button.js';
import { formDialog, confirmDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid } from '../../tools/kit.js';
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
  hourLabel,
} from '../../tools/watch.js';

const who = r => r.user || r.name || r.actor || '—';
const list = r => (Array.isArray(r) ? r.join(', ') : r);

// ---------- 1. Sign-ins ----------
function signIns() {
  const checks = [
    {
      id: 'failed-hours',
      title: lt('Failed sign-ins by hour'),
      why: lt('A burst of failed sign-ins at night often means someone is guessing passwords.'),
      path: '/api/v1/b9/secure/failed-login-hours',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 14, min: 1, max: 90 }],
      rows: r => (r.rows || []).filter(x => x.failures > 0),
      count: r => (r.rows || []).filter(x => x.failures > 0 && x.night).length,
      countWord: n => lt('{a} night hours with failures', { a: n }),
      cols: [
        { label: lt('Hour'), get: r => hourLabel(r.hour) },
        { label: lt('Failed sign-ins'), get: r => r.failures },
        { label: lt('Accounts aimed at'), get: r => r.accounts },
        { label: lt('Night time'), get: r => (r.night ? lt('Yes') : '') },
      ],
      good: lt('No failed sign-ins in this period.'),
      fix: lt('If many accounts fail in the same hour, ask those people to change their passwords.'),
    },
    {
      id: 'lockouts',
      title: lt('Accounts that are locked now'),
      why: lt(
        'An account locks after too many wrong passwords and opens again by itself. You can open it sooner if you are sure it is the real person.',
      ),
      path: '/api/v1/b8/secure/lockouts',
      cols: [
        { label: lt('Account'), get: r => r.externalId },
        { label: lt('Wrong passwords'), get: r => r.failures },
        { label: lt('Opens again in'), get: r => lt('{a} seconds', { a: r.secondsLeft }) },
      ],
      body: (res, el, reload) => {
        if (!(res.rows || []).length) return el.append(note(lt('Nobody is locked out right now.')));
        el.append(
          grid(res.rows, [
            { label: lt('Account'), get: r => r.externalId },
            { label: lt('Wrong passwords'), get: r => r.failures },
            { label: lt('Opens again in'), get: r => lt('{a} seconds', { a: r.secondsLeft }) },
            {
              label: '',
              get: r =>
                button(lt('Unlock now'), {
                  small: true,
                  onclick: async () => {
                    if (
                      !(await confirmDialog({
                        title: lt('Unlock {a}?', { a: r.externalId }),
                        text: lt('Only unlock if you have confirmed it is the real person.'),
                        confirmLabel: lt('Unlock'),
                      }))
                    )
                      return;
                    await save(
                      () => api.post('/api/v1/b8/secure/lockouts/unlock', { externalId: r.externalId }),
                      lt('Account unlocked'),
                      reload,
                    );
                  },
                }),
            },
          ]),
        );
      },
    },
    {
      id: 'ip-churn',
      title: lt('Accounts using many networks'),
      why: lt(
        'One person signing in from many different networks in a short time can mean a shared or stolen password.',
      ),
      path: '/api/v1/b8/secure/login-ip-churn',
      filters: [{ name: 'max', label: lt('More than (networks)'), value: 3, min: 1, max: 50 }],
      cols: [
        { label: lt('Account'), get: r => r.user },
        { label: lt('Different networks'), get: r => r.ips },
        { label: lt('Sign-ins'), get: r => r.logins },
      ],
      good: lt('Nobody is signing in from an unusual number of networks.'),
    },
    {
      id: 'token-ips',
      title: lt('One sign-in used from two places'),
      why: lt('A sign-in session that appears from two networks may have been copied.'),
      path: '/api/v1/b8/secure/token-ips',
      cols: [
        { label: lt('Flagged'), get: r => whenAt(r.at) },
        { label: lt('Account'), get: r => r.user },
        { label: lt('Addresses'), get: r => list(r.ips) },
      ],
      good: lt('No sign-in session has been used from two places.'),
      fix: lt('Ask the person to sign out everywhere and sign in again.'),
    },
    {
      id: 'default-pw',
      title: lt('Accounts still on a starter password'),
      why: lt(
        'The demonstration accounts that come with the system share a known password. They must be changed or removed before real use.',
      ),
      path: '/api/v1/b8/secure/default-credentials',
      cols: [
        { label: lt('Account'), get: r => r.account },
        { label: lt('College ID'), get: r => r.externalId },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Place on the weak-password list'), get: r => r.matched },
      ],
      good: lt('No account uses a starter password.'),
      fix: lt(
        'Real accounts come from the college directory. Starter accounts should not exist once the real directory is connected.',
      ),
    },
    {
      id: 'probing',
      title: lt('Someone trying many classes'),
      why: lt(
        'A person who is refused again and again, in class after class, may be looking for classes they were not given.',
      ),
      path: '/api/v1/b8/secure/session-probing',
      filters: [{ name: 'distinct', label: lt('At least (different classes)'), value: 5, min: 2, max: 100 }],
      cols: [
        { label: lt('Account'), get: r => r.user },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Different classes'), get: r => r.sessions },
        { label: lt('Last refused'), get: r => whenAt(r.last) },
      ],
      good: lt('Nobody has been trying classes they were not given.'),
    },
    {
      id: 'mfa',
      title: lt('Two-step sign-in for staff'),
      why: lt(
        'Administrators and auditors must switch on two-step sign-in. This shows who has, and who is running out of time.',
      ),
      path: '/api/v1/b6/security/mfa-status',
      count: r => (r.rows || []).filter(x => !x.enrolled).length,
      countWord: n => lt('{a} without it', { a: n }),
      summary: r => lt('Grace period for new accounts: {a} days.', { a: r.graceDaysLeft }),
      cols: [
        { label: lt('Name'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Switched on'), get: r => yesNo(r.enrolled) },
        { label: lt('Days left to do it'), get: r => (r.enrolled ? '' : days(r.daysLeft)) },
      ],
    },
    {
      id: 'mfa-roles',
      title: lt('Two-step sign-in, role by role'),
      why: lt('The same question by group, to see which group is behind.'),
      path: '/api/v1/b4/governance/mfa-coverage',
      rows: r => r.roles || [],
      count: r => (r.roles || []).filter(x => x.coveragePct < 100).length,
      summary: r => lt('Required for: {a}.', { a: list(r.required) }),
      cols: [
        { label: lt('Role'), get: r => r.role },
        { label: lt('Accounts'), get: r => r.accounts },
        { label: lt('Enrolled'), get: r => r.enrolled },
        { label: lt('Coverage'), get: r => `${r.coveragePct}%` },
        { label: lt('Still missing'), get: r => list(r.missing) },
      ],
    },
    {
      id: 'inactive-admins',
      title: lt('Administrators who never sign in'),
      why: lt(
        'An administrator account nobody uses is a door left unlocked. Switch off the ones that are not needed.',
      ),
      path: '/api/v1/b8/secure/inactive-admins',
      filters: [{ name: 'days', label: lt('Idle at least (days)'), value: 60, min: 1, max: 730 }],
      body: (res, el, reload) => {
        if (!(res.rows || []).length)
          return el.append(note(lt('Every administrator account has been used recently.')));
        el.append(
          grid(res.rows, [
            { label: lt('Name'), get: r => r.name },
            { label: lt('Role'), get: r => r.role },
            { label: lt('Last sign-in'), get: r => (r.lastLogin ? whenAt(r.lastLogin) : lt('Never')) },
            { label: lt('Days idle'), get: r => r.idleDays },
            {
              label: '',
              get: r =>
                button(lt('Switch off account'), {
                  small: true,
                  kind: 'danger-outline',
                  onclick: async () => {
                    if (
                      !(await confirmDialog({
                        title: lt('Switch off {a}?', { a: r.name }),
                        text: lt(
                          'They will not be able to sign in. You can switch the account on again from People.',
                        ),
                        confirmLabel: lt('Switch off'),
                        danger: true,
                      }))
                    )
                      return;
                    await save(
                      () => api.post('/api/v1/b8/secure/inactive-admins/deactivate', { userId: r.userId }),
                      lt('Account switched off'),
                      reload,
                    );
                  },
                }),
            },
          ]),
        );
      },
    },
  ];
  return checkList(checks, { open: ['failed-hours', 'default-pw'] }).el;
}

// ---------- 2. Administrator activity ----------
function adminActivity() {
  const baseline = live('/api/v1/b8/secure/privilege-diff', (r, box, reload) => {
    box.append(h('p', {}, r.summary || ''));
    if (r.rows?.length)
      box.append(
        grid(r.rows, [
          { label: lt('Account'), get: x => x.name },
          { label: lt('Change'), get: x => x.change },
          { label: lt('From'), get: x => x.from },
          { label: lt('To'), get: x => x.to },
          { label: lt('Level'), get: x => level(x.severity) },
        ]),
      );
    else box.append(note(lt('Nobody’s role has changed since the saved baseline.')));
    box.append(
      row(
        actionButton(lt('Save today’s roles as the proposed baseline'), () =>
          save(
            () => api.post('/api/v1/b8/secure/privilege-diff/propose', {}),
            lt('Baseline proposed'),
            reload,
          ),
        ),
        r.pending
          ? actionButton(
              lt('Approve the proposal'),
              async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Approve the proposed baseline?'),
                    text: lt('From now on, changes are measured against these roles.'),
                    confirmLabel: lt('Approve'),
                  }))
                )
                  return;
                await save(
                  () => api.post('/api/v1/b8/secure/privilege-diff/approve', {}),
                  lt('Baseline approved'),
                  reload,
                );
              },
              { kind: 'primary' },
            )
          : null,
      ),
    );
    if (r.pending)
      box.append(
        warnNote(
          lt(
            'A new baseline is waiting for approval. One administrator proposes it and a different one approves it.',
          ),
        ),
      );
  });
  const checks = [
    {
      id: 'off-hours',
      title: lt('Administrator actions at night or on weekends'),
      why: lt('Changes made outside working hours are not wrong, but they are worth a glance.'),
      path: '/api/v1/b9/secure/off-hours-admin',
      filters: [
        { name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 },
        { name: 'fromHour', label: lt('Night starts (hour)'), value: 22, min: 0, max: 23 },
        { name: 'toHour', label: lt('Night ends (hour)'), value: 5, min: 0, max: 23 },
      ],
      count: r => r.total ?? (r.rows || []).length,
      cols: [
        { label: lt('When'), get: r => whenAt(r.at) },
        { label: lt('Who'), get: r => r.actor },
        { label: lt('Action'), get: r => r.type },
        { label: lt('On'), get: r => r.target },
      ],
      good: lt('All administrator actions happened in working hours.'),
    },
    {
      id: 'actions',
      title: lt('Who does the most'),
      why: lt('If one administrator does nearly everything, nobody is there to notice a mistake.'),
      path: '/api/v1/b9/secure/admin-actions',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 }],
      count: r => (r.rows || []).filter(x => x.flag).length,
      cols: [
        { label: lt('Administrator'), get: r => r.actor },
        { label: lt('Actions'), get: r => r.events },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
        { label: lt('Most common'), get: r => r.topTypes },
        { label: lt('Note'), get: r => (r.flag ? level('watch', r.flag) : '') },
      ],
    },
    {
      id: 'dominance',
      title: lt('Who writes most of the record'),
      why: lt('Shows which accounts produce the largest share of everything the system recorded.'),
      path: '/api/v1/b9/secure/actor-dominance',
      count: () => 0,
      cols: [
        { label: lt('Account'), get: r => r.actor },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Events'), get: r => r.events },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
      ],
    },
    {
      id: 'perm-changes',
      title: lt('Recent changes to who may do what'),
      why: lt('Every time someone is given or loses a role, it is counted here by day.'),
      path: '/api/v1/b9/secure/permission-changes',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 }],
      cols: [
        { label: lt('Day'), get: r => r.day },
        { label: lt('What happened'), get: r => r.type },
        { label: lt('Times'), get: r => r.count },
        { label: lt('Last done by'), get: r => r.lastActor },
      ],
      good: lt('Nobody has been given or lost a role in this period.'),
    },
    {
      id: 'student-staff',
      title: lt('Students doing teacher actions'),
      why: lt(
        'A student account that performs trainer actions may have been given too much power or may be shared.',
      ),
      path: '/api/v1/b9/secure/student-staff-actions',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 60, min: 1, max: 365 }],
      cols: [
        { label: lt('When'), get: r => whenAt(r.at) },
        { label: lt('Student'), get: r => r.actor },
        { label: lt('Action'), get: r => r.type },
        { label: lt('On'), get: r => r.target },
      ],
      good: lt('No student has used a teacher action.'),
    },
    {
      id: 'concurrent',
      title: lt('People in several live classes at once'),
      why: lt('One account in two live classes at the same moment can mean two people are using it.'),
      path: '/api/v1/b9/secure/concurrent-memberships',
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Live classes'), get: r => r.sessions },
        { label: lt('Which'), get: r => list(r.titles) },
      ],
      good: lt('Nobody is in two live classes at once.'),
    },
    {
      id: 'invite',
      title: lt('Class links being over-used'),
      why: lt('A class link passed around beyond the class can let strangers in.'),
      path: '/api/v1/b9/secure/invite-misuse',
      filters: [{ name: 'perDay', label: lt('More than (per day)'), value: 20, min: 1, max: 1000 }],
      cols: [
        { label: lt('Finding'), get: r => r.kind },
        { label: lt('Created by'), get: r => r.who },
        { label: lt('Detail'), get: r => r.detail },
      ],
      good: lt('No class link has been over-used.'),
    },
    {
      id: 'downloads',
      title: lt('Many downloads in one hour'),
      why: lt('A quick run of downloads can mean someone is copying class material.'),
      path: '/api/v1/b8/secure/download-bursts',
      filters: [
        { name: 'min', label: lt('At least (downloads)'), value: 5, min: 2, max: 500 },
        { name: 'days', label: lt('Look back (days)'), value: 7, min: 1, max: 90 },
      ],
      cols: [
        { label: lt('Hour'), get: r => r.hour },
        { label: lt('Account'), get: r => r.user },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Downloads'), get: r => r.downloads },
      ],
      good: lt('No unusual download bursts.'),
    },
    {
      id: 'replay-conc',
      title: lt('Recordings watched very heavily by one person'),
      why: lt(
        'One person watching far more than others is worth a conversation, especially if they also download.',
      ),
      path: '/api/v1/b9/secure/replay-concentration',
      filters: [{ name: 'minViews', label: lt('At least (views in a day)'), value: 15, min: 3, max: 500 }],
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Day'), get: r => r.day },
        { label: lt('Views'), get: r => r.views },
        { label: lt('Different recordings'), get: r => r.recordings },
        { label: lt('Downloads'), get: r => `${r.downloadPct}%` },
      ],
      good: lt('Recording views are spread out evenly.'),
    },
    {
      id: 'exports',
      title: lt('Who exported data'),
      why: lt('Everyone who downloaded a report or export in this period, and how much.'),
      path: '/api/v1/b8/secure/data-exports',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 365 }],
      cols: [
        { label: lt('Account'), get: r => r.user },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Kind of export'), get: r => r.kind },
        { label: lt('Times'), get: r => r.count },
        { label: lt('Latest'), get: r => whenAt(r.latest) },
      ],
      good: lt('No data has been exported in this period.'),
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(
      lt('Role baseline'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'A saved list of who holds which role. Any difference from it is shown here so a change cannot go unnoticed.',
          ),
        ),
        baseline.el,
      ),
    ),
    card(lt('What administrators did'), checkList(checks, { open: ['off-hours'] }).el),
  );
}

// ---------- 3. Files and chat ----------
function filesAndChat() {
  const checks = [
    {
      id: 'virus',
      title: lt('Virus scanning of uploads'),
      why: lt('Uploaded files should be scanned before anyone opens them.'),
      path: '/api/v1/b6/security/clamav',
      count: r => (r.configured ? (r.found || 0) + (r.errors || 0) : 1),
      countWord: n => lt('{a} to look at', { a: n }),
      body: (r, el) => {
        el.append(
          r.configured
            ? note(lt('A virus scanner is connected.'))
            : warnNote(lt('No virus scanner is connected. Uploads are checked by type and size only.')),
        );
        el.append(
          tiles([
            [lt('Scanned'), r.scanned],
            [lt('Infected'), r.found],
            [lt('Skipped'), r.skipped],
            [lt('Scan errors'), r.errors],
            [lt('Scanner required'), yesNo(r.required)],
          ]),
        );
        if (r.last) el.append(note(lt('Last scan: {a}', { a: whenAt(r.last?.at || r.last) })));
      },
    },
    {
      id: 'refusals',
      title: lt('Uploads that were refused'),
      why: lt('Files the system turned away, and why.'),
      path: '/api/v1/b6/security/upload-refusals',
      cols: [
        { label: lt('When'), get: r => whenAt(r.ts) },
        { label: lt('File'), get: r => r.file },
        { label: lt('Why'), get: r => r.why },
      ],
      good: lt('No upload has been refused lately.'),
    },
    {
      id: 'quota',
      title: lt('Upload space used today'),
      why: lt('Each person has a daily limit on uploads. This shows who has used some of it.'),
      path: '/api/v1/b7/ops/upload-quota',
      count: r => (r.rows || []).filter(x => x.mb >= (x.limitMb || Infinity) * 0.8).length,
      countWord: n => lt('{a} near the limit', { a: n }),
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Uploaded in 24 hours'), get: r => `${r.mb} MB` },
        { label: lt('Limit'), get: r => `${r.limitMb} MB` },
      ],
      good: lt('Nobody has uploaded anything today.'),
    },
    {
      id: 'types',
      title: lt('Material whose type does not match its name'),
      why: lt('A file called “notes.pdf” that is not really a PDF is a common trick.'),
      path: '/api/v1/b8/secure/material-types',
      count: r => (r.rows || []).filter(x => !/^ok/i.test(x.result)).length,
      summary: r => lt('{a} fine, {b} could not be checked.', { a: r.ok, b: r.unchecked }),
      cols: [
        { label: lt('File'), get: r => r.title },
        { label: lt('Extension'), get: r => r.ext },
        { label: lt('Version'), get: r => r.version },
        { label: lt('Result'), get: r => r.result },
      ],
      good: lt('Every checked file is what it says it is.'),
    },
    {
      id: 'hash',
      title: lt('Files that changed after upload'),
      why: lt(
        'Every file is fingerprinted when uploaded. If the fingerprint no longer matches, the file was altered.',
      ),
      path: '/api/v1/b8/secure/hash-reverify',
      summary: r => lt('{a} items re-checked.', { a: r.checked }),
      cols: [
        { label: lt('Kind'), get: r => r.kind },
        { label: lt('Item'), get: r => r.name },
        { label: lt('Result'), get: r => r.result },
      ],
      good: lt('Everything still matches its fingerprint.'),
    },
    {
      id: 'chat-secrets',
      title: lt('Passwords or keys pasted into chat'),
      why: lt('If someone pastes a password or key in a class chat, the whole class can read it.'),
      path: '/api/v1/b8/secure/chat-secrets',
      cols: [
        { label: lt('When'), get: r => whenAt(r.at) },
        { label: lt('Class'), get: r => r.class },
        { label: lt('Kind'), get: r => r.kind },
      ],
      good: lt('No secrets were found in class chat.'),
      fix: lt(
        'Ask the person to change that password at once. The message itself is not shown here on purpose.',
      ),
    },
    {
      id: 'ledger-pii',
      title: lt('Personal details in the audit record'),
      why: lt('The audit record should not hold phone numbers, emails or long ID numbers in the clear.'),
      path: '/api/v1/b6/security/ledger-pii',
      summary: r => lt('{a} events read.', { a: r.eventsScanned }),
      cols: [
        { label: lt('Kind of event'), get: r => r.type },
        { label: lt('Emails'), get: r => r.email },
        { label: lt('Phones'), get: r => r.phone },
        { label: lt('Long numbers'), get: r => r.longNumber },
        { label: lt('Masked example'), get: r => r.example },
      ],
      good: lt('No personal details were found in the audit record.'),
    },
    {
      id: 'consent',
      title: lt('Students who have not agreed to the current terms'),
      why: lt('When the recording and privacy terms change, each student must agree again.'),
      path: '/api/v1/b8/secure/consent-refresh',
      cols: [
        { label: lt('Student'), get: r => r.student },
        { label: lt('Agreed to version'), get: r => r.version },
        { label: lt('Current version'), get: r => r.current },
        { label: lt('When'), get: r => whenAt(r.at) },
      ],
      good: lt('Every student has agreed to the current terms.'),
    },
  ];
  return checkList(checks, { open: ['virus'] }).el;
}

// ---------- 4. Code and network ----------
function codeAndNetwork() {
  const webhook = live('/api/v1/b6/security/webhook/deliveries', (r, box, reload) => {
    box.append(
      r.configured
        ? note(lt('Serious alerts are also sent to an outside address.'))
        : warnNote(lt('No outside alert address is set. Serious alerts only appear in this screen.')),
    );
    box.append(
      row(
        button(r.configured ? lt('Change alert address') : lt('Set alert address'), {
          onclick: async () => {
            const v = await formDialog({
              title: lt('Where should serious alerts be sent?'),
              text: lt(
                'The address of a service that accepts alerts (for example the college helpdesk). The secret lets that service check the alert came from here.',
              ),
              fields: [
                { name: 'url', label: lt('Address'), required: true, placeholder: 'https://…', type: 'url' },
                {
                  name: 'secret',
                  label: lt('Shared secret'),
                  required: true,
                  minLength: 16,
                  hint: lt('At least 16 characters.'),
                },
                {
                  name: 'minSeverity',
                  label: lt('Send from this level up (critical, high, medium)'),
                  value: 'critical',
                },
              ],
              submitLabel: lt('Save address'),
            });
            if (v)
              await save(() => api.put('/api/v1/b6/security/webhook', v), lt('Alert address saved'), reload);
          },
        }),
        r.configured
          ? actionButton(lt('Send a test alert'), () =>
              save(() => api.post('/api/v1/b6/security/webhook/test', {}), lt('Test alert sent'), reload),
            )
          : null,
      ),
    );
    if (r.rows?.length)
      box.append(
        grid(r.rows, [
          { label: lt('When'), get: x => whenAt(x.ts) },
          { label: lt('Alert'), get: x => x.kind },
          { label: lt('Result'), get: x => x.status },
          { label: lt('Attempts'), get: x => x.attempts },
        ]),
      );
  });
  const checks = [
    {
      id: 'source',
      title: lt('Risky patterns in the program code'),
      why: lt(
        'An automatic read of the program for patterns that are often unsafe. “High” findings should be looked at by a developer before real use.',
      ),
      path: '/api/v1/b6/security/source-scan',
      count: r => r.bySeverity?.high || 0,
      countWord: n => lt('{a} high', { a: n }),
      summary: r =>
        lt('{a} files read, {b} findings ({c} high, {d} medium).', {
          a: r.files,
          b: r.total,
          c: r.bySeverity?.high || 0,
          d: r.bySeverity?.medium || 0,
        }),
      cols: [
        { label: lt('Level'), get: r => level(r.severity) },
        { label: lt('File'), get: r => r.file },
        { label: lt('Line'), get: r => r.line },
        { label: lt('Pattern'), get: r => r.rule },
      ],
      limit: 60,
    },
    {
      id: 'secrets',
      title: lt('Secrets written into the code'),
      why: lt('Passwords or keys written into program files can be read by anyone who has the files.'),
      path: '/api/v1/b6/security/secret-scan',
      summary: r => lt('{a} files read.', { a: r.files }),
      cols: [
        { label: lt('File'), get: r => r.file },
        { label: lt('Line'), get: r => r.line },
        { label: lt('Pattern'), get: r => r.rule },
        { label: lt('Starts with'), get: r => r.sample },
      ],
      good: lt('No secrets found in the code.'),
      fix: lt('Move each one into the server settings file and change the value that was exposed.'),
    },
    {
      id: 'deps',
      title: lt('Outside software we depend on'),
      why: lt('Each outside package is a risk if it is old or no longer looked after.'),
      path: '/api/v1/b6/security/dependencies',
      count: r => (r.rows || []).filter(x => !/^(ok|pass|good|none)/i.test(x.status)).length,
      cols: [
        { label: lt('Item'), get: r => r.item },
        {
          label: lt('Status'),
          get: r => level(/^(ok|pass|good|none)/i.test(r.status) ? 'ok' : 'watch', r.status),
        },
        { label: lt('Detail'), get: r => r.detail },
      ],
    },
    {
      id: 'tls',
      title: lt('Secure connection (HTTPS)'),
      why: lt(
        'Without a secure connection, passwords and class video can be read by anyone on the same network.',
      ),
      path: '/api/v1/b6/security/tls',
      count: r => (r.enabled || r.requestWasSecure ? 0 : 1),
      countWord: () => lt('Not secure'),
      body: (r, el) => {
        el.append(
          tiles([
            [lt('Secure port'), r.enabled ? r.port : lt('Off')],
            [lt('This visit was secure'), yesNo(r.requestWasSecure)],
            [lt('Certificate runs out'), whenAt(r.notAfter)],
          ]),
        );
        if (r.error) el.append(h('p', { class: 'error' }, r.error));
        if (!r.enabled && !r.requestWasSecure) {
          el.append(
            warnNote(lt('Put the system behind a web server with a certificate before real people use it.')),
          );
          el.append(
            actionButton(lt('Prepare web server files'), async () => {
              const v = await formDialog({
                title: lt('Prepare web server files'),
                text: lt(
                  'This writes ready-made settings for a web server that adds the secure connection. It does not change anything on this server.',
                ),
                fields: [
                  {
                    name: 'domain',
                    label: lt('Website name'),
                    required: true,
                    placeholder: 'live.example.ac.ke',
                  },
                  { name: 'engine', label: lt('Web server (caddy or nginx)'), value: 'caddy' },
                  { name: 'upstream', label: lt('Where this system runs'), value: 'app:4300' },
                ],
                submitLabel: lt('Prepare files'),
              });
              if (v) await save(() => api.post('/api/v1/b10/sec/tls-proxy', v), lt('Files prepared'));
            }),
          );
        }
      },
    },
    {
      id: 'replay',
      title: lt('Repeated-request guard'),
      why: lt(
        'Each request carries a one-time code, so a request that someone recorded cannot be sent again.',
      ),
      path: '/api/v1/b6/security/replay-guard',
      count: () => 0,
      body: (r, el) =>
        el.append(
          tiles([
            [lt('Codes remembered'), r.storedNonces],
            [lt('Window'), lt('{a} seconds', { a: r.windowSec })],
            [lt('Blocked since start'), r.blockedSinceStart],
          ]),
        ),
    },
    {
      id: 'ntp',
      title: lt('Does the clock agree with the world?'),
      why: lt('If the server clock is wrong, sign-in codes and the audit record are wrong too.'),
      path: '/api/v1/b10/sec/ntp',
      count: r => (r.rows || []).filter(x => !/^ok|good/i.test(x.verdict || '')).length,
      tools: (res, reload) =>
        row(
          actionButton(lt('Check the clock now'), () =>
            save(() => api.post('/api/v1/b10/sec/ntp/check', {}), lt('Clock checked'), reload),
          ),
        ),
      cols: [
        { label: lt('When'), get: r => whenAt(r.at) },
        { label: lt('Time server'), get: r => r.host },
        { label: lt('Offset'), get: r => (r.offsetMs != null ? `${r.offsetMs} ms` : '—') },
        { label: lt('Delay'), get: r => (r.delayMs != null ? `${r.delayMs} ms` : '—') },
        { label: lt('Verdict'), get: r => r.verdict },
      ],
      good: lt('No clock check has been recorded yet. Press “Check the clock now”.'),
    },
  ];
  const probes = [
    [
      'pii-scan',
      lt('Scan the logs for personal details'),
      lt('Reads the log files for phone numbers and emails that should never be there.'),
      '/api/v1/b10/sec/pii-scan',
    ],
    [
      'xss-scan',
      lt('Check the pages for script injection'),
      lt('Sends harmless test text to the pages and checks that it comes back safely.'),
      '/api/v1/b10/sec/xss-scan',
    ],
  ];
  const probeCards = probes.map(([id, label, text, path]) => {
    const out = h('div', { class: 'stack' });
    return card(
      label,
      h(
        'div',
        { class: 'stack' },
        note(text),
        actionButton(label, async () => {
          const res = await save(() => api.post(path, {}), lt('Check finished'));
          if (!res) return;
          out.replaceChildren(
            grid(res.rows || [], [
              { label: lt('Result'), get: r => level(/pass|ok/i.test(r.result) ? 'ok' : 'fail', r.result) },
              { label: lt('Check'), get: r => r.check },
              { label: lt('Expected'), get: r => r.expected },
              { label: lt('Found'), get: r => r.actual },
            ]),
          );
        }),
        out,
      ),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('The program and its connection'), checkList(checks, { open: ['source'] }).el),
    ...probeCards,
    card(lt('Alerts sent outside'), webhook.el),
  );
}

// ---------- 5. Keys and evidence ----------
function keysAndEvidence() {
  const keysBox = live('/api/v1/b9/cap/keys', (r, box, reload) => {
    box.append(h('p', {}, r.summary));
    box.append(
      grid(r.rows, [
        { label: lt('Key'), get: k => k.label },
        {
          label: lt('In place'),
          get: k => level(k.present === 'yes' || k.present === true ? 'ok' : 'missing', String(k.present)),
        },
        { label: lt('Looked after by'), get: k => k.owner || lt('Nobody recorded') },
        { label: lt('Change every'), get: k => days(k.rotateEveryDays) },
        { label: lt('Last changed'), get: k => (k.lastRotated ? whenAt(k.lastRotated) : lt('Not recorded')) },
        {
          label: lt('Status'),
          get: k =>
            level(
              k.status === 'ok' ? 'ok' : /overdue|no owner/.test(k.status) ? 'overdue' : 'watch',
              k.status,
            ),
        },
        {
          label: '',
          get: k =>
            row(
              button(lt('Record owner'), { small: true, onclick: () => recordOwner(k, reload) }),
              button(lt('Revoke'), { small: true, kind: 'danger-outline', onclick: () => revoke(k, reload) }),
            ),
        },
      ]),
    );
  });
  async function recordOwner(k, reload) {
    const v = await formDialog({
      title: lt('Who looks after {a}?', { a: k.label }),
      text: lt('The owner is the person accountable for this key.'),
      fields: [
        { name: 'owner', label: lt('Owner'), required: true, value: k.owner || '' },
        {
          name: 'rotateEveryDays',
          label: lt('Change it every (days)'),
          type: 'number',
          value: k.rotateEveryDays || 180,
          min: 7,
          max: 1095,
        },
        {
          name: 'reason',
          label: lt('Why you are recording this'),
          required: true,
          minLength: 5,
          multiline: true,
        },
      ],
      submitLabel: lt('Save owner'),
    });
    if (v)
      await save(
        () =>
          api.post('/api/v1/b9/cap/keys', {
            key: k.key,
            owner: v.owner,
            rotateEveryDays: Number(v.rotateEveryDays),
            reason: v.reason,
          }),
        lt('Owner saved'),
        reload,
      );
  }
  async function revoke(k, reload) {
    const v = await formDialog({
      title: lt('Revoke {a}', { a: k.label }),
      text: lt(
        'Use this when the key may have been seen by someone it should not. Everything that used it must be given a new one.',
      ),
      fields: [{ name: 'reason', label: lt('What happened'), required: true, minLength: 5, multiline: true }],
      submitLabel: lt('Revoke this key'),
      danger: true,
    });
    if (!v) return;
    if (
      !(await confirmDialog({
        title: lt('Really revoke?'),
        text: lt('This is written to the audit trail with your name.'),
        confirmLabel: lt('Yes, revoke'),
        danger: true,
      }))
    )
      return;
    await save(
      () => api.post('/api/v1/b9/cap/keys/revoke', { key: k.key, reason: v.reason }),
      lt('Key revoked'),
      reload,
    );
  }
  const lockBox = live('/api/v1/b10/sec/append-only', (r, box, reload) => {
    box.append(
      grid(r.rows, [
        { label: lt('File'), get: x => x.file },
        { label: lt('Exists'), get: x => x.exists },
        {
          label: lt('Add-only lock'),
          get: x =>
            level(x.appendOnly === 'yes' || x.appendOnly === true ? 'ok' : 'watch', String(x.appendOnly)),
        },
        { label: lt('Note'), get: x => x.note },
      ]),
    );
    box.append(
      row(
        button(lt('Lock the files'), {
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Lock the audit files?'),
                text: lt('They can then only be added to, never changed.'),
                confirmLabel: lt('Lock'),
              }))
            )
              return;
            await save(() => api.post('/api/v1/b10/sec/append-only/lock', {}), lt('Files locked'), reload);
          },
        }),
        button(lt('Unlock the files'), {
          kind: 'danger-outline',
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Unlock the audit files?'),
                text: lt('Only do this for a repair. Unlocking is written to the audit trail.'),
                confirmLabel: lt('Unlock'),
                danger: true,
              }))
            )
              return;
            await save(
              () => api.post('/api/v1/b10/sec/append-only/unlock', {}),
              lt('Files unlocked'),
              reload,
            );
          },
        }),
      ),
    );
  });
  const checks = [
    {
      id: 'failures',
      title: lt('Times the audit record failed its own check'),
      why: lt(
        'Every important action is written in a chain where each entry depends on the one before. A break means something was changed.',
      ),
      path: '/api/v1/b6/ledger/integrity-failures',
      cols: [
        { label: lt('When'), get: r => whenAt(r.ts) },
        { label: lt('Kind'), get: r => r.kind },
        { label: lt('Detail'), get: r => r.detail },
      ],
      good: lt('The audit record has never failed its check.'),
    },
    {
      id: 'tail',
      title: lt('Last repair of the audit record'),
      why: lt(
        'If the server stopped in the middle of writing, the end of the record is repaired when it starts again.',
      ),
      path: '/api/v1/b6/ledger/tail-repair',
      count: () => 0,
      body: (r, el) =>
        el.append(
          tiles(
            Object.entries(r || {})
              .filter(([, v]) => v !== null && typeof v !== 'object')
              .slice(0, 6)
              .map(([k, v]) => [
                k.replace(/([A-Z])/g, ' $1').toLowerCase(),
                typeof v === 'boolean' ? yesNo(v) : String(v),
              ]),
          ),
        ),
    },
    {
      id: 'growth',
      title: lt('How fast the record is growing'),
      why: lt('A sudden jump in events can mean something is looping or being attacked.'),
      path: '/api/v1/b8/secure/ledger-growth',
      count: r => (r.rows || []).length,
      summary: r => lt('This hour: {a} events. Usual: {b}.', { a: r.hourEvents, b: r.median }),
      cols: [
        { label: lt('Hour'), get: r => r.hour },
        { label: lt('Events'), get: r => r.events },
        { label: lt('Usual'), get: r => r.median },
        { label: lt('Biggest contributors'), get: r => list(r.top) },
      ],
      good: lt('Growth is normal.'),
    },
    {
      id: 'risks',
      title: lt('What the protections do not stop'),
      why: lt('An honest list of what each protection stops and what is still possible.'),
      path: '/api/v1/b6/ledger/residual-risks',
      count: () => 0,
      cols: [
        { label: lt('Protection'), get: r => r.mechanism },
        { label: lt('Stops'), get: r => r.stops },
        { label: lt('Still possible'), get: r => r.residual },
        { label: lt('Measured here'), get: r => r.evidence },
        { label: lt('State'), get: r => r.state },
      ],
    },
    {
      id: 'offsite',
      title: lt('Copies kept somewhere else'),
      why: lt('A second copy that the server cannot change, so it survives a break-in.'),
      path: '/api/v1/b10/sec/offsite',
      tools: (res, reload) =>
        row(
          actionButton(lt('Copy now'), () =>
            save(() => api.post('/api/v1/b10/sec/offsite/run', {}), lt('Copy made'), reload),
          ),
        ),
      cols: [
        { label: lt('Backup'), get: r => r.name },
        { label: lt('Size'), get: r => (r.bytes != null ? `${Math.round(r.bytes / 1024)} KB` : '—') },
        { label: lt('Status'), get: r => r.status },
        { label: lt('Locked until'), get: r => whenAt(r.lockedUntil) },
        { label: lt('Copied'), get: r => whenAt(r.copiedAt) },
      ],
      good: lt('No copy has been made yet. Press “Copy now”.'),
    },
  ];
  const drillOut = h('div', { class: 'stack' });
  return h(
    'div',
    { class: 'stack' },
    card(
      lt('Keys and secrets'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'The system uses a few secret keys. Each should have a person who looks after it and a date for changing it.',
          ),
        ),
        keysBox.el,
      ),
      {
        actions: button(lt('Open the key handling steps'), {
          small: true,
          onclick: () => window.open('/api/v1/b9/cap/keys/procedure', '_blank'),
        }),
      },
    ),
    card(lt('Is the evidence trail trustworthy?'), checkList(checks).el),
    card(
      lt('Lock on the audit files'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Audit files that can only be added to cannot be quietly rewritten.')),
        lockBox.el,
      ),
    ),
    card(
      lt('Recovery drill'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Rehearses restoring from backup on a copy. Nothing live is changed.')),
        actionButton(lt('Run the recovery drill'), async () => {
          if (
            !(await confirmDialog({
              title: lt('Run the recovery drill?'),
              text: lt('It takes a little while and works on a copy.'),
              confirmLabel: lt('Run drill'),
            }))
          )
            return;
          const res = await save(() => api.post('/api/v1/b10/sec/dr-drill', {}), lt('Drill finished'));
          if (res)
            drillOut.replaceChildren(
              grid(res.rows || [], [
                { label: lt('Result'), get: r => level(/pass|ok/i.test(r.result) ? 'ok' : 'fail', r.result) },
                { label: lt('Check'), get: r => r.check },
                { label: lt('Expected'), get: r => r.expected },
                { label: lt('Found'), get: r => r.actual },
              ]),
            );
        }),
        drillOut,
      ),
    ),
  );
}

export default async function securityWatch(ctx) {
  const { root } = ctx;
  root.append(
    note(
      lt(
        'Checks of sign-ins, administrator activity, files, code and keys. Open a check to see it. “Nothing found” means it is clear.',
      ),
    ),
  );
  sectioned(
    root,
    ctx,
    [
      { id: 'sign', label: lt('Sign-ins'), build: () => signIns() },
      { id: 'admins', label: lt('Administrator activity'), build: () => adminActivity() },
      { id: 'files', label: lt('Files and chat'), build: () => filesAndChat() },
      { id: 'code', label: lt('Code and network'), build: () => codeAndNetwork() },
      { id: 'keys', label: lt('Keys and evidence'), build: () => keysAndEvidence() },
    ],
    { label: lt('Security sections'), idPrefix: 'sec' },
  );
}
