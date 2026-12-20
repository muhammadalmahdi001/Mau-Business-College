// B11-033/034/035/036 browser module: the trainer's poll queue and agenda planner, and the student's pre-join materials and dashboard resources.
import { h, clear, toast } from '/js/ui.js';
import { api } from '/js/api.js';
export default async function (c) {
  const el = h('div', { class: 'card' }),
    S = c?.sid ? `/api/v1/sessions/${c.sid}` : null;
  const out = h('div');
  async function trainer() {
    const q = (await api.get(S + '/b11/poll-queue')).result.rows,
      ag = (await api.get(S + '/b11/agenda-plan')).result;
    clear(out).append(
      h('h4', {}, 'Prepared polls'),
      h(
        'ol',
        {},
        q.map(x =>
          h(
            'li',
            {},
            x.question + ' ',
            h(
              'button',
              {
                disabled: x.state !== 'ready',
                onclick: async () => {
                  try {
                    await api.post(`${S}/b11/poll-queue/${x.id}/launch`, {});
                    toast('Poll opened');
                    trainer();
                  } catch (e) {
                    toast(e.data?.error || e.message, true);
                  }
                },
              },
              'Launch',
            ),
          ),
        ),
      ),
      h('h4', {}, `Agenda: ${ag.totalMinutes} of ${ag.classMinutes} minutes`),
      h(
        'ul',
        {},
        ag.warnings.map(w => h('li', {}, w)),
      ),
    );
  }
  async function student() {
    const r = (await api.get('/api/v1/b11/dashboard-resources')).result.rows;
    clear(out).append(
      h('h4', {}, 'Resources for your next classes'),
      h(
        'ul',
        {},
        r.map(x => h('li', {}, `${x.title}: ${x.materials} file(s)`)),
      ),
    );
  }
  el.append(out);
  return {
    el,
    async start() {
      try {
        if (S && c.isStaff) await trainer();
        else if (!S) await student();
      } catch {}
    },
  };
}
