// L7-004: class templates. Save the agenda and polls of a class that went well, then lay them into the next class in one step.
// Polls are saved with the text of their options (not option ids), so they can be rebuilt in any class. Applying never
// deletes anything: agenda items are added after the existing ones and polls are created as drafts.
export default {
  id: 'l7-class-templates',
  order: 7304,
  group: 'l7',
  codes: {
    'L7-004': [
      'B',
      'Class templates: save a class’s agenda and polls, apply them to another class as drafts, share with other trainers',
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('l7_templates');
    const view = (x, uid) => ({
      id: x.id,
      title: x.title,
      owner: ctx.kit.userName(x.ownerId),
      mine: x.ownerId === uid,
      shared: !!x.shared,
      agenda: x.agenda,
      polls: x.polls,
      createdAt: x.createdAt,
      uses: x.uses || 0,
    });
    const readable = (x, r) => x && (x.ownerId === r.user.id || x.shared || r.user.role === 'admin');

    ctx.route('POST', '/api/v1/sessions/:sid/l7/templates', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..100',
        shared: 'bool?',
        includeAgenda: 'bool?',
        includePolls: 'bool?',
      });
      const ag = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
      const agenda =
        b.includeAgenda === false ? [] : ag.items.map(i => ({ title: i.title, minutes: i.minutes || 5 }));
      const polls =
        b.includePolls === false
          ? []
          : ctx.db
              .t('polls')
              .where(p => p.sessionId === r.session.id)
              .map(p => {
                const text = id => (p.options || []).find(o => o.id === id)?.text;
                return {
                  title: p.title,
                  type: p.type,
                  options: (p.options || []).map(o => o.text),
                  correct: (p.correct || []).map(text).filter(Boolean),
                  points: p.points || 0,
                  anonymous: !!p.anonymous,
                };
              });
      if (!agenda.length && !polls.length) throw new ctx.HttpError(409, 'nothing_to_save');
      const x = T().insert({
        ownerId: r.user.id,
        title: b.title,
        shared: !!b.shared,
        agenda,
        polls,
        createdAt: Date.now(),
        uses: 0,
      });
      ctx.log.audit(r, 'l7.template.saved', { agenda: agenda.length, polls: polls.length }, x.id);
      return { template: view(x, r.user.id) };
    });
    ctx.route('GET', '/api/v1/l7/templates', { need: 'trainer' }, r => ({
      templates: T()
        .where(x => x.ownerId === r.user.id || x.shared)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(x => view(x, r.user.id)),
    }));
    ctx.route('PATCH', '/api/v1/l7/templates/:id', { need: 'trainer' }, r => {
      const x = T().get(r.params.id);
      if (!x || x.ownerId !== r.user.id) throw new ctx.HttpError(404, 'template_not_found');
      const b = ctx.validate(r.body, { title: 'str:3..100?', shared: 'bool?' });
      T().update(x.id, b);
      return { template: view(T().get(x.id), r.user.id) };
    });
    ctx.route('DELETE', '/api/v1/l7/templates/:id', { need: 'trainer' }, r => {
      const x = T().get(r.params.id);
      if (!x || x.ownerId !== r.user.id) throw new ctx.HttpError(404, 'template_not_found');
      T().remove(x.id);
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/templates/:id/apply', { need: 'teaching' }, r => {
      const x = T().get(r.params.id);
      if (!readable(x, r)) throw new ctx.HttpError(404, 'template_not_found');
      if (['ended', 'cancelled'].includes(r.session.status)) throw new ctx.HttpError(409, 'class_is_over');
      const ag = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
      const have = new Set(ag.items.map(i => String(i.title).trim().toLowerCase()));
      let items = 0,
        polls = 0,
        skipped = 0;
      for (const i of x.agenda) {
        if (have.has(i.title.trim().toLowerCase())) {
          skipped++;
          continue;
        }
        if (ag.items.length >= 30) break;
        ag.items.push({
          id: ctx.uid('ag'),
          title: i.title,
          minutes: i.minutes,
          done: false,
          fromTemplate: x.id,
        });
        items++;
      }
      ctx.save();
      const make = ctx.routeTable.find(q => q.method === 'POST' && q.p === '/api/v1/sessions/:sid/polls');
      for (const p of x.polls) {
        const opts = p.options || [];
        const correct = (p.correct || []).map(t => 'o' + (opts.indexOf(t) + 1)).filter(id => id !== 'o0');
        try {
          make.handler({
            ...r,
            body: {
              title: p.title,
              type: p.type,
              options: opts.length ? opts : undefined,
              correct: correct.length ? correct : undefined,
              points: p.points,
              anonymous: p.anonymous,
            },
          });
          polls++;
        } catch {
          skipped++;
        }
      }
      T().update(x.id, { uses: (x.uses || 0) + 1 });
      if (items) ctx.rt.publish(r.session.id, 'agenda.update', { items: ag.items, currentId: ag.currentId });
      ctx.log.audit(r, 'l7.template.applied', { items, polls, skipped }, x.id);
      return { agendaItemsAdded: items, pollsCreated: polls, skipped };
    });
  },
};
