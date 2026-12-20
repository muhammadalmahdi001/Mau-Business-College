// Keys and sealing: protect the evidence. Seal the class log so it can only grow, check it against an outside witness,
// see whether stored data is encrypted, rotate secret keys with a second administrator's approval, and set microphone
// processing for all calls.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, checkField, selectField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, panel, stack, figures, verdict, rowsTable } from '../../tools/desk/kit.js';

const say = e =>
  ({
    second_administrator_required: lt('A different administrator must approve this.'),
    rotation_already_open: lt('A rotation for this key is already open.'),
    witness_failed: lt('The witness could not be reached.'),
    no_open_request: lt('That request is no longer open.'),
  })[e.message] ||
  e.plain ||
  e.message;
const c0 = { api };

export default function sealing(ctx = {}) {
  const me = ctx.me || {};
  const host = ctx.root;
  const seal = () =>
    panel(c0, {
      title: lt('Seal the class log'),
      why: lt(
        'Sealing makes the log file append-only at the operating-system level: new lines can be added but old ones cannot be changed or removed, even by a mistake.',
      ),
      path: '/api/v1/b11/ledger/seal',
      draw(r, box, reload) {
        box.append(
          rowsTable(r.result.rows, [
            { label: lt('File'), get: x => h('code', {}, String(x.file).split('/').slice(-2).join('/')) },
            {
              label: lt('Sealed'),
              get: x =>
                x.verified ? chip(lt('Yes'), 'covered', 'check') : chip(lt('Not yet'), 'waiting', 'alert'),
            },
            { label: lt('Note'), get: x => x.error || '' },
          ]),
          actionButton(
            lt('Seal now'),
            async () => {
              const ok = await confirmDialog({
                title: lt('Seal the log files?'),
                text: lt('They become append-only. Nothing is lost, but old lines can no longer be edited.'),
                confirmLabel: lt('Seal'),
              });
              if (!ok) return;
              try {
                await api.post('/api/v1/b11/ledger/seal', {});
                toast(lt('Sealed.'));
                reload();
              } catch (e) {
                toast(say(e), { tone: 'error' });
              }
            },
            { kind: 'primary' },
          ),
        );
      },
    });

  const witness = () =>
    panel(c0, {
      title: lt('Outside witness'),
      why: lt(
        'The newest log fingerprint is sent to a separate system. If someone altered the log, the fingerprints would no longer match.',
      ),
      path: '/api/v1/b11/ledger/remote-witness',
      draw(r, box, reload) {
        const w = r.result;
        box.append(
          w.configured
            ? verdict('ok', lt('A witness is set up.'))
            : verdict(
                'warn',
                lt('No witness is set up.'),
                lt('Without one, the log can only be checked against itself.'),
              ),
          figures([
            { label: lt('Checkpoints kept'), value: w.localCheckpoints },
            { label: lt('Sent to the witness'), value: w.sentToWitness },
            { label: lt('Last entry number'), value: w.lastSeq ?? '—' },
            { label: lt('Last sent'), value: w.lastAt ? fmtDateTime(w.lastAt) : lt('Never') },
          ]),
          w.configured
            ? h(
                'div',
                { class: 'row' },
                actionButton(lt('Send the newest checkpoint'), async () => {
                  try {
                    await api.post('/api/v1/b11/ledger/remote-witness/send', {});
                    toast(lt('Sent.'));
                    reload();
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                  }
                }),
                actionButton(lt('Check against the witness'), async () => {
                  try {
                    const v = (await api.post('/api/v1/b11/ledger/remote-witness/verify', {})).result;
                    toast(
                      v.ok === false
                        ? lt('The witness does not match. Investigate.')
                        : lt('The witness agrees.'),
                      { tone: v.ok === false ? 'error' : 'info' },
                    );
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                  }
                }),
              )
            : null,
        );
      },
    });

  const rest = () =>
    panel(c0, {
      title: lt('Is stored data encrypted?'),
      why: lt(
        'Whether the data and secret files on the server are encrypted, and whether recordings are sealed as they are written.',
      ),
      path: '/api/v1/b12/rest/status',
      draw(r, box) {
        const x = r.result;
        box.append(
          verdict(/^NOT/.test(x.verdict) ? 'bad' : 'ok', x.verdict),
          figures([
            {
              label: lt('Key set'),
              value: x.keyConfigured ? lt('Yes') : lt('No'),
              tone: x.keyConfigured ? 'ok' : 'bad',
            },
            { label: lt('Data file'), value: x.dataFile },
            { label: lt('Secrets file'), value: x.secretsFile },
            {
              label: lt('Last encrypted write'),
              value: x.lastEncryptedWriteAt ? fmtDateTime(x.lastEncryptedWriteAt) : '—',
            },
          ]),
          x.plaintextLeftovers?.length
            ? verdict('warn', lt('Readable leftovers remain: {a}', { a: x.plaintextLeftovers.length }))
            : null,
        );
      },
    });

  const recs = () =>
    panel(c0, {
      title: lt('Are recordings sealed?'),
      why: lt('Counts of recording pieces that are encrypted and those that are still readable.'),
      path: '/api/v1/b12/rest/recordings',
      draw(r, box) {
        const x = r.result;
        box.append(
          figures([
            { label: lt('Recordings'), value: x.recordings },
            { label: lt('Sealed pieces'), value: x.sealedChunks, tone: 'ok' },
            { label: lt('Readable pieces'), value: x.plainChunks, tone: x.plainChunks ? 'warn' : undefined },
            { label: lt('Final files encrypted'), value: x.encryptedFinalFiles },
            {
              label: lt('Final files readable'),
              value: x.plainFinalFiles,
              tone: x.plainFinalFiles ? 'warn' : undefined,
            },
          ]),
          x.keyConfigured
            ? null
            : verdict('warn', lt('No encryption key is set, so recordings are stored readable.')),
        );
      },
    });

  const requestCard = (free, reload) => {
    if (!free.length) return null;
    const which = selectField(
      lt('Which key'),
      free.map(k => ({ value: k.key, label: k.label })),
      { value: free[0].key },
    );
    const reason = textField(lt('Why should it be changed?'), {
      placeholder: lt('At least 10 characters'),
      maxlength: 300,
    });
    return card(
      lt('Ask for a rotation'),
      h(
        'div',
        { class: 'stack' },
        which.el,
        reason.el,
        actionButton(
          lt('Ask for the rotation'),
          async () => {
            if (reason.value().length < 10)
              return toast(lt('Give a reason of at least 10 characters.'), { tone: 'error' });
            try {
              await api.post(`/api/v1/b12/keys/${which.value()}/request`, { reason: reason.value() });
              toast(lt('Requested. A second administrator must approve it.'));
              reload();
            } catch (e) {
              toast(say(e), { tone: 'error' });
            }
          },
          { kind: 'primary' },
        ),
      ),
      { headingLevel: 'h4' },
    );
  };

  const keys = () => {
    const wrap = panel(c0, {
      title: lt('Secret keys'),
      why: lt(
        'Each secret key has a rotation plan. A rotation is asked for by one administrator and approved by a different one.',
      ),
      path: '/api/v1/b12/keys/plan',
      every: 60,
      draw(r, box, reload) {
        const open = r.requests.filter(q => ['requested', 'in_progress'].includes(q.status));
        box.append(
          rowsTable(r.plan, [
            { label: lt('Key'), get: k => k.label },
            { label: lt('How it is changed'), get: k => k.method },
            { label: lt('Status'), get: k => k.status },
            {
              label: lt('Due in'),
              get: k => (k.dueInDays == null ? '—' : lt('{a} days', { a: k.dueInDays })),
            },
            { label: lt('Open request'), get: k => k.pending || '—' },
          ]),
          requestCard(
            r.plan.filter(k => !k.pending),
            reload,
          ),
          open.length
            ? h(
                'div',
                { class: 'stack' },
                h('h4', {}, lt('Waiting for a decision')),
                open.map(q =>
                  card(
                    q.key,
                    h(
                      'div',
                      { class: 'stack' },
                      h('p', {}, q.reason),
                      h('p', { class: 'muted small' }, lt('Asked {a}.', { a: fmtDateTime(q.createdAt) })),
                      q.requestedBy === me.id
                        ? h(
                            'p',
                            { class: 'muted' },
                            lt('You asked for this, so a different administrator must approve it.'),
                          )
                        : h(
                            'div',
                            { class: 'row' },
                            actionButton(
                              lt('Approve and rotate now'),
                              async () => {
                                const ok = await confirmDialog({
                                  title: lt('Rotate this key now?'),
                                  text: lt('The old key stops working as soon as this runs.'),
                                  confirmLabel: lt('Rotate'),
                                  danger: true,
                                });
                                if (!ok) return;
                                try {
                                  await api.post(`/api/v1/b12/keys/requests/${q.id}/approve`, {});
                                  toast(lt('Rotated.'));
                                  reload();
                                } catch (e) {
                                  toast(say(e), { tone: 'error' });
                                }
                              },
                              { kind: 'danger' },
                            ),
                            actionButton(lt('Reject'), async () => {
                              await api.post(`/api/v1/b12/keys/requests/${q.id}/reject`, {});
                              reload();
                            }),
                          ),
                      q.checklist?.length
                        ? h(
                            'ol',
                            { class: 'rows' },
                            q.checklist.map((s, i) =>
                              h(
                                'li',
                                {},
                                h('div', { class: 'grow' }, s.text || s.step || s),
                                s.done
                                  ? chip(lt('Done'), 'covered', 'check')
                                  : actionButton(
                                      lt('Mark done'),
                                      async () => (
                                        await api.post(`/api/v1/b12/keys/requests/${q.id}/step`, {
                                          index: i + 1,
                                        }),
                                        reload()
                                      ),
                                      { small: true },
                                    ),
                              ),
                            ),
                          )
                        : null,
                    ),
                    { headingLevel: 'h4' },
                  ),
                ),
              )
            : null,
        );
      },
    });
    return wrap;
  };

  const audio = () =>
    panel(c0, {
      title: lt('Microphone processing for all calls'),
      why: lt(
        'These switches apply to everyone’s microphone. Echo removal and noise reduction help most rooms; turn automatic volume off for music or very quiet speakers.',
      ),
      path: '/api/v1/b11/audio/constraints',
      draw(r, box, reload) {
        const p = r.result.prefs;
        const echo = checkField(lt('Remove echo'), { checked: p.echoCancellation });
        const noise = checkField(lt('Reduce background noise'), { checked: p.noiseSuppression });
        const gain = checkField(lt('Even out the volume automatically'), { checked: p.autoGainControl });
        box.append(
          echo.el,
          noise.el,
          gain.el,
          actionButton(
            lt('Save'),
            async () => {
              try {
                await api.put('/api/v1/b11/audio/constraints', {
                  echoCancellation: echo.value(),
                  noiseSuppression: noise.value(),
                  autoGainControl: gain.value(),
                });
                toast(lt('Saved. It applies the next time someone joins.'));
                reload();
              } catch (e) {
                toast(say(e), { tone: 'error' });
              }
            },
            { kind: 'primary' },
          ),
        );
      },
    });

  const g = group(
    [
      { id: 'seal', label: lt('Log sealing'), build: () => stack(seal(), witness()) },
      { id: 'rest', label: lt('Encryption'), build: () => stack(rest(), recs()) },
      { id: 'keys', label: lt('Secret keys'), build: () => stack(keys()) },
      { id: 'audio', label: lt('Sound'), build: () => stack(audio()) },
    ],
    { label: lt('Keys and sealing'), prefix: 'seal' },
  );
  host?.append(g.el);
  return g;
}
