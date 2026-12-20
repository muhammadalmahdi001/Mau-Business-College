// My data: download everything the learner has made as one file, restore from such a file on a new device, see what
// is stored where, and delete notes. Restoring never overwrites a newer copy and shows exactly what it will do first.
import { h, mount, download } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { safeStorage, metric } from '../../learn/common.js';
import { currentPrefs } from '../../learn/prefs-sync.js';
import { DECK_KEY } from './study.js';
import { LOG_KEY, parseLog } from '../../learn/lib/study-log.js';
import { ONBOARDING_KEY, parseState } from '../../learn/lib/onboarding.js';
import {
  buildBackup,
  toFileText,
  validateBackup,
  planImport,
  mergeDecks,
  mergeLogs,
} from '../../learn/lib/backup.js';

const readJson = (store, key, fallback) => {
  try {
    return JSON.parse(store?.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
};

// The restore summary, built from translatable pieces so it reads fully in either language.
function planText(plan) {
  const bits = [];
  if (plan.notes.add.length) bits.push(lt('{n} new notes', { n: plan.notes.add.length }));
  if (plan.notes.replace.length)
    bits.push(lt('{n} notes updated to the newer copy', { n: plan.notes.replace.length }));
  if (plan.notes.skip.length) bits.push(lt('{n} notes left as they are', { n: plan.notes.skip.length }));
  if (plan.cards.add) bits.push(lt('{n} new flashcards', { n: plan.cards.add }));
  if (plan.cards.upgrade) bits.push(lt('{n} flashcards with better progress', { n: plan.cards.upgrade }));
  if (plan.sessions.add) bits.push(lt('{n} study sessions', { n: plan.sessions.add }));
  const g = Object.keys(plan.goals).length;
  if (g) bits.push(lt('{n} goals', { n: g }));
  return bits.length ? bits.join(', ') : '';
}

async function gather(store) {
  const [exp, goals] = await Promise.all([
    api.get('/api/v1/learner/notes-export'),
    api.get('/api/v1/learner/goals'),
  ]);
  return buildBackup({
    notes: exp.notes,
    goals: goals.goals,
    prefs: currentPrefs(),
    deck: readJson(store, DECK_KEY, []),
    studyLog: parseLog(store?.getItem(LOG_KEY)),
    onboarding: parseState(store?.getItem(ONBOARDING_KEY)),
  });
}

async function applyImport(backup, plan, store) {
  const d = backup.data;
  let notesDone = 0;
  let notesSkipped = 0;
  const wanted = new Set([...plan.notes.add, ...plan.notes.replace]);
  for (const n of d.notes.filter(x => wanted.has(x.sessionId))) {
    try {
      const cur = await api.get(`/api/v1/learner/notes/${n.sessionId}`);
      await api.put(`/api/v1/learner/notes/${n.sessionId}`, {
        text: n.text,
        version: cur.version,
        tags: n.tags,
        pinned: n.pinned,
        marks: n.marks,
      });
      notesDone += 1;
    } catch {
      notesSkipped += 1; // a class this learner cannot open, or a conflict: left alone
    }
  }
  if (Object.keys(plan.goals).length)
    await api.put('/api/v1/learner/goals', { goals: plan.goals }).catch(() => {});
  if (store) {
    store.setItem(DECK_KEY, JSON.stringify(mergeDecks(readJson(store, DECK_KEY, []), d.deck)));
    store.setItem(LOG_KEY, JSON.stringify(mergeLogs(parseLog(store.getItem(LOG_KEY)), d.studyLog)));
  }
  return { notesDone, notesSkipped };
}

function exportCard(store) {
  return card(
    lt('Download a backup'),
    h(
      'div',
      { class: 'stack' },
      h(
        'p',
        {},
        lt(
          'One file with your notes, goals, flashcards, study log and preferences. Keep it somewhere safe, like your email or a memory stick.',
        ),
      ),
      actionButton(
        lt('Download my backup'),
        async () => {
          const backup = await gather(store);
          const day = new Date(backup.createdAt).toISOString().slice(0, 10);
          download(`measur-learner-backup-${day}.json`, toFileText(backup), 'application/json');
          toast(
            lt('Backup downloaded: {n} notes, {c} flashcards.', {
              n: backup.data.notes.length,
              c: backup.data.deck.length,
            }),
            { tone: 'success' },
          );
        },
        { kind: 'primary', icon: 'download' },
      ),
    ),
  );
}

function importCard(store, onDone) {
  const out = h('div', { class: 'stack' });
  const input = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'sr-only',
    id: 'backup-file',
    onchange: async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024)
        return mount(
          out,
          banner('problem', lt('That file is too large'), lt('A backup is normally well under 5 MB.')),
        );
      const text = await file.text();
      const v = validateBackup(text);
      if (!v.ok)
        return mount(
          out,
          banner(
            'problem',
            lt('This file cannot be used'),
            h(
              'ul',
              {},
              v.errors.map(x => h('li', {}, x)),
            ),
          ),
        );
      const backup = JSON.parse(text);
      const [exp, goals] = await Promise.all([
        api.get('/api/v1/learner/notes-export'),
        api.get('/api/v1/learner/goals'),
      ]);
      const plan = planImport(backup, {
        currentNotes: exp.notes,
        currentGoals: goals.goals,
        deck: readJson(store, DECK_KEY, []),
        studyLog: parseLog(store?.getItem(LOG_KEY)),
      });
      mount(
        out,
        banner(
          'info',
          lt('Backup from {date}', { date: new Date(backup.createdAt).toLocaleString() }),
          planText(plan)
            ? lt('Restoring will add: {what}.', { what: planText(plan) })
            : lt('Nothing new: your data already has everything in this file.'),
          h(
            'div',
            { class: 'row' },
            actionButton(
              lt('Restore now'),
              async () => {
                const r = await applyImport(backup, plan, store);
                mount(
                  out,
                  banner(
                    'covered',
                    lt('Restore finished'),
                    lt('{n} notes restored.', { n: r.notesDone }) +
                      (r.notesSkipped
                        ? ' ' +
                          lt('{n} could not be restored because the class is not open to you.', {
                            n: r.notesSkipped,
                          })
                        : ''),
                  ),
                );
                onDone();
              },
              { kind: 'primary', small: true, icon: 'check' },
            ),
            button(lt('Cancel'), {
              small: true,
              onclick: () => {
                mount(out);
                input.value = '';
              },
            }),
          ),
        ),
      );
    },
  });
  return card(
    lt('Restore from a backup'),
    h(
      'div',
      { class: 'stack' },
      h(
        'p',
        {},
        lt(
          'Use this on a new phone or after clearing your browser. Newer notes you already have are never replaced by older ones.',
        ),
      ),
      h(
        'label',
        { class: 'btn btn-secondary', for: 'backup-file' },
        icon('upload'),
        h('span', {}, lt('Choose a backup file')),
      ),
      input,
      out,
    ),
  );
}

export default async function myData({ root, scope }) {
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('My data'),
      lede: lt('What is stored about your learning, where it is, and how to take it with you.'),
    }),
    body,
  );
  const store = safeStorage();

  async function draw() {
    let exp;
    let goals;
    try {
      [exp, goals] = await Promise.all([
        api.get('/api/v1/learner/notes-export'),
        api.get('/api/v1/learner/goals'),
      ]);
    } catch (e) {
      return mount(
        body,
        banner(
          'problem',
          lt('Could not load your data'),
          e.plain || lt('Check that you are online, then try again.'),
        ),
      );
    }
    const deck = readJson(store, DECK_KEY, []);
    const log = parseLog(store?.getItem(LOG_KEY));
    mount(
      body,
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Notes'), exp.notes.length, { iconName: 'pencil', hint: lt('On your account') }),
        metric(lt('Flashcards'), deck.length, { iconName: 'layers', hint: lt('On this device') }),
        metric(lt('Study sessions'), log.length, { iconName: 'clock', hint: lt('On this device') }),
        metric(lt('Goals set'), Object.values(goals.goals).filter(v => v !== null).length, {
          iconName: 'target',
          hint: lt('On your account'),
        }),
      ),
      card(
        lt('Where things are kept'),
        h(
          'ul',
          { class: 'rows' },
          h(
            'li',
            {},
            h('span', { class: 'icon-bubble' }, icon('lock')),
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, lt('On your account')),
              h(
                'div',
                { class: 'sub' },
                lt(
                  'Notes, goals and preferences. Only you can read your notes: not your trainer, not other learners.',
                ),
              ),
            ),
          ),
          h(
            'li',
            {},
            h('span', { class: 'icon-bubble' }, icon('database')),
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, lt('On this device only')),
              h(
                'div',
                { class: 'sub' },
                lt(
                  'Flashcards, study log, replay positions and anything waiting to be sent. These are lost if you clear this browser, so download a backup.',
                ),
              ),
            ),
          ),
        ),
        { actions: h('a', { href: '#/offline' }, lt('Open the offline centre')) },
      ),
      exportCard(store),
      importCard(store, draw),
      card(
        lt('Delete my notes'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            {},
            lt(
              'Removes every note you wrote, on your account. Download a backup first if you might want them back.',
            ),
          ),
          actionButton(
            lt('Delete all my notes'),
            async () => {
              if (!exp.notes.length) return toast(lt('You have no notes to delete.'));
              if (
                !(await confirmDialog({
                  title: lt('Delete all {n} notes?', { n: exp.notes.length }),
                  text: lt('This cannot be undone.'),
                  confirmLabel: lt('Delete all notes'),
                  danger: true,
                }))
              )
                return;
              let gone = 0;
              for (const n of exp.notes)
                await api
                  .del(`/api/v1/learner/notes/${n.sessionId}`)
                  .then(() => (gone += 1))
                  .catch(() => {});
              toast(lt('{n} notes deleted.', { n: gone }), { tone: 'success' });
              draw();
            },
            { kind: 'danger-outline', icon: 'trash' },
          ),
        ),
      ),
    );
  }
  await draw();
  void scope;
}
