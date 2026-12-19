// Planned downtime: tell people before the system goes down, and stop new live classes from starting while a server is
// being updated. "Wind down" lets running classes finish; once none are left it is safe to restart.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, dateTimeField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, stack, panel, figures, verdict, rowsTable } from '../../tools/desk/kit.js';

const say = e =>
  ({
    bad_window: lt('The end must be after the start.'),
    window_too_long: lt('A window can be at most a week.'),
  })[e.message] ||
  e.plain ||
  e.message;
const c0 = { api };
const stamp = d => d.toISOString().slice(0, 16);

export default async function downtime({ root }) {
  const wind = () =>
    panel(c0, {
      title: lt('Wind down for an update'),
      why: lt(
        'Stops new live classes from starting so running ones can finish. When none are left, it is safe to restart the server.',
      ),
      path: '/api/v1/b3/drain',
      every: 15,
      draw(r, box, reload) {
        const reason = textField(lt('Why?'), {
          placeholder: lt('For example: updating to the new version'),
          maxlength: 200,
        });
        box.append(
          r.draining
            ? verdict('warn', lt('Winding down since {a}.', { a: fmtDateTime(r.since) }), r.reason)
            : verdict('ok', lt('Normal. New classes can start.')),
          figures([
            { label: lt('Live classes now'), value: r.liveClasses, tone: r.liveClasses ? 'warn' : 'ok' },
            {
              label: lt('Safe to restart'),
              value: r.safeToDeploy ? lt('Yes') : lt('Not yet'),
              tone: r.safeToDeploy ? 'ok' : 'warn',
            },
          ]),
          r.draining
            ? actionButton(
                lt('Go back to normal'),
                async () => {
                  await api.post('/api/v1/b3/drain/off', {});
                  toast(lt('Back to normal.'));
                  reload();
                },
                { kind: 'primary' },
              )
            : h(
                'div',
                { class: 'stack' },
                reason.el,
                actionButton(
                  lt('Start winding down'),
                  async () => {
                    if (reason.value().length < 3)
                      return toast(lt('Say why, in a few words.'), { tone: 'error' });
                    const ok = await confirmDialog({
                      title: lt('Stop new classes starting?'),
                      text: lt(
                        'Classes already running continue. New ones cannot go live until you go back to normal.',
                      ),
                      confirmLabel: lt('Start winding down'),
                      danger: true,
                    });
                    if (!ok) return;
                    await api.post('/api/v1/b3/drain/on', { reason: reason.value() });
                    reload();
                  },
                  { kind: 'danger' },
                ),
              ),
        );
      },
    });

  const notice = () => {
    const box = panel(c0, {
      title: lt('Downtime notice'),
      why: lt(
        'People in classes during this time are told in advance. Set it, and clear it when the work is done or cancelled.',
      ),
      path: '/api/v1/b6/admin/maintenance',
      draw(r, box2, reload) {
        const w = r.window;
        const from = dateTimeField(lt('From'), { value: stamp(new Date(Date.now() + 86400000)) });
        const to = dateTimeField(lt('Until'), { value: stamp(new Date(Date.now() + 86400000 + 7200000)) });
        const why = textField(lt('What is happening?'), {
          placeholder: lt('For example: server move, no access'),
          maxlength: 200,
        });
        box2.append(
          w
            ? verdict(
                r.active ? 'bad' : 'info',
                r.active
                  ? lt('Downtime is in progress.')
                  : lt('Planned: {a} to {b}.', { a: fmtDateTime(w.from), b: fmtDateTime(w.to) }),
                w.reason,
              )
            : verdict('ok', lt('No downtime is planned.')),
          r.affected.length
            ? h(
                'div',
                {},
                h('h4', {}, lt('Classes that fall inside it ({a})', { a: r.affected.length })),
                rowsTable(r.affected, [
                  { label: lt('Class'), get: x => x.title },
                  { label: lt('When'), get: x => fmtDateTime(x.plannedStart ?? x.start) },
                ]),
              )
            : null,
          w
            ? actionButton(lt('Clear the notice'), async () => {
                await api.del('/api/v1/b6/admin/maintenance');
                toast(lt('Notice cleared.'));
                reload();
              })
            : null,
          h(
            'div',
            { class: 'stack' },
            h('h4', {}, w ? lt('Change it') : lt('Plan downtime')),
            h('div', { class: 'grid-2' }, from.el, to.el),
            why.el,
            actionButton(
              lt('Save the notice'),
              async () => {
                try {
                  const f = from.timestamp(),
                    t = to.timestamp();
                  if (!f || !t) return toast(lt('Choose both times.'), { tone: 'error' });
                  const res = await api.put('/api/v1/b6/admin/maintenance', {
                    from: stamp(new Date(f)),
                    to: stamp(new Date(t)),
                    reason: why.value(),
                  });
                  toast(lt('Saved. {a} class(es) are inside the window.', { a: res.affected }));
                  reload();
                } catch (e) {
                  toast(say(e), { tone: 'error' });
                }
              },
              { kind: 'primary' },
            ),
          ),
        );
      },
    });
    return box;
  };

  const limits = () =>
    panel(c0, {
      title: lt('How much load one person or address may put on the system'),
      why: lt(
        'Protects the system when one computer or account asks for too much at once. Lower values are safer; raise them only if people behind a shared college network are being refused.',
      ),
      path: '/api/v1/b6/limits',
      every: 30,
      draw(r, box, reload) {
        const perIp = textField(lt('Most requests at once from one address'), {
          type: 'number',
          value: String(r.limits.maxInFlightPerIp),
          min: 5,
          max: 5000,
        });
        const perUser = textField(lt('Most live streams for one person'), {
          type: 'number',
          value: String(r.limits.maxStreamsPerUser),
          min: 1,
          max: 50,
        });
        box.append(
          figures([
            { label: lt('Addresses busy now'), value: r.inFlightAddresses },
            { label: lt('Streams open'), value: r.openStreams },
            {
              label: lt('Refused since the server started'),
              value: r.rejectedSinceStart,
              tone: r.rejectedSinceStart ? 'warn' : 'ok',
            },
          ]),
          r.rejectedSinceStart
            ? verdict(
                'warn',
                lt('Some requests were refused for being over the limit.'),
                lt('If many people share one college network address, raise the first limit.'),
              )
            : null,
          h('div', { class: 'grid-2' }, perIp.el, perUser.el),
          actionButton(
            lt('Save the limits'),
            async () => {
              try {
                await api.put('/api/v1/b6/limits', {
                  maxInFlightPerIp: Number(perIp.value()),
                  maxStreamsPerUser: Number(perUser.value()),
                });
                toast(lt('Limits saved.'));
                reload();
              } catch (e) {
                toast(e.plain || e.message, { tone: 'error' });
              }
            },
            { kind: 'primary' },
          ),
        );
      },
    });

  const g = group(
    [
      { id: 'drain', label: lt('Wind down'), build: () => stack(wind()) },
      { id: 'notice', label: lt('Downtime notice'), build: () => stack(notice()) },
      { id: 'limits', label: lt('Load limits'), build: () => stack(limits()) },
    ],
    { label: lt('Downtime'), prefix: 'down' },
  );
  root.append(g.el);
  return g;
}
