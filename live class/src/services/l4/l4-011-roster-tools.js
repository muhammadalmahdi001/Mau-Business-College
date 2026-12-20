// L4-011: who answers, who works with whom. A fair random picker (nobody is picked twice until everyone has been) and a group maker
// that splits the learners who are actually in the room into teams, tries not to repeat earlier pairings, and can write the result on
// the board as a table. Both work from the live roster, not a typed list.
import { l4Service, wbState, pushOps, newId, presentLearners } from '../../lib/l4.js';

const rnd = (arr, rand = Math.random) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
// Fair pick: from those not yet picked in this round; when the round is complete, start a new one.
export function pickFair(people, picked, n, rand = Math.random) {
  const out = [];
  let used = new Set(picked);
  for (let i = 0; i < n && i < people.length; i++) {
    let pool = people.filter(p => !used.has(p.userId) && !out.includes(p));
    if (!pool.length) {
      used = new Set(out.map(p => p.userId));
      pool = people.filter(p => !used.has(p.userId));
      if (!pool.length) break;
    }
    const p = pool[Math.floor(rand() * pool.length)];
    out.push(p);
    used.add(p.userId);
  }
  return { picks: out, used: [...used] };
}
// Teams as even as possible; among many random tries keep the one that repeats the fewest pairs from earlier groupings.
export function makeGroups(people, { count, size }, history = [], rand = Math.random, tries = 200) {
  const n = people.length;
  const k = count || Math.max(1, Math.ceil(n / size));
  const pairs = new Set();
  for (const g of history)
    for (const grp of g)
      for (let i = 0; i < grp.length; i++)
        for (let j = i + 1; j < grp.length; j++) pairs.add([grp[i], grp[j]].sort().join('|'));
  let best = null,
    bestScore = Infinity;
  for (let t = 0; t < tries; t++) {
    const sh = rnd(people, rand);
    const groups = Array.from({ length: k }, () => []);
    sh.forEach((p, i) => groups[i % k].push(p));
    let score = 0;
    for (const g of groups)
      for (let i = 0; i < g.length; i++)
        for (let j = i + 1; j < g.length; j++)
          if (pairs.has([g[i].userId, g[j].userId].sort().join('|'))) score++;
    if (score < bestScore) {
      best = groups;
      bestScore = score;
      if (!score) break;
    }
  }
  return { groups: best, repeatedPairs: bestScore };
}

export default l4Service({
  id: 'l4-roster-tools',
  code: 'L4-011',
  order: 7211,
  text: 'Roster tools: fair random picker and balanced group maker (avoids repeating earlier pairings) from the learners actually in the room, optionally written to the board as a table',
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/l4/roster/pick', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, {
        n: 'num:1..10?',
        page: 'str:1..20?',
        write: 'bool?',
        reset: 'bool?',
        x: 'num?',
        y: 'num?',
      });
      const people = presentLearners(ctx, r.session.id);
      if (!people.length) throw new ctx.HttpError(409, 'no_learners_present');
      const s = wbState(ctx, r.session.id);
      if (b.reset) s.turns.picked = [];
      const { picks, used } = pickFair(people, s.turns.picked || [], Math.round(b.n || 1));
      s.turns.picked = used.length >= people.length ? [] : used;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.pick', {
        names: picks.map(p => p.name),
        ids: picks.map(p => p.userId),
      });
      if (b.write && b.page) {
        const page = s.pages.find(p => p.id === b.page);
        if (page)
          pushOps(ctx, r, s, page, [
            {
              t: 'add',
              o: {
                id: newId('k'),
                k: 'text',
                x: b.x ?? 120,
                y: b.y ?? 200,
                text: picks.map(p => p.name).join(', '),
                size: 44,
                bold: true,
                color: '#1b3a4b',
              },
            },
          ]);
      }
      return {
        picks: picks.map(p => ({ userId: p.userId, name: p.name })),
        remaining: Math.max(0, people.length - used.length),
        round: used.length >= people.length ? 'complete' : 'running',
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/roster/groups', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, {
        count: 'num:1..20?',
        size: 'num:2..20?',
        page: 'str:1..20?',
        write: 'bool?',
        x: 'num?',
        y: 'num?',
        names: 'arr:..12?',
      });
      if (!b.count && !b.size) throw new ctx.HttpError(400, 'count_or_size_required');
      const people = presentLearners(ctx, r.session.id);
      if (people.length < 2) throw new ctx.HttpError(409, 'not_enough_learners');
      const s = wbState(ctx, r.session.id);
      const hist = s.turns.groupHistory || [];
      const out = makeGroups(
        people,
        { count: b.count && Math.min(b.count, people.length), size: b.size },
        hist,
      );
      s.turns.groupHistory = [...hist, out.groups.map(g => g.map(p => p.userId))].slice(-6);
      ctx.save();
      const view = out.groups.map((g, i) => ({
        name: b.names?.[i] || `Group ${i + 1}`,
        members: g.map(p => ({ userId: p.userId, name: p.name })),
      }));
      ctx.rt.publish(r.session.id, 'wb.groups', {
        groups: view.map(g => ({ name: g.name, members: g.members.map(m => m.name) })),
      });
      let id = null;
      if (b.write && b.page) {
        const page = s.pages.find(p => p.id === b.page);
        if (page) {
          const rows = Math.max(...view.map(g => g.members.length)) + 1,
            cols = view.length;
          const cells = [];
          for (let rr = 0; rr < rows; rr++)
            for (let c = 0; c < cols; c++)
              cells.push(rr === 0 ? view[c].name : view[c].members[rr - 1]?.name || '');
          id = newId('k');
          pushOps(ctx, r, s, page, [
            {
              t: 'add',
              o: {
                id,
                k: 'table',
                rows,
                cols,
                cells,
                cw: Math.min(170, Math.floor(820 / cols)),
                rh: 40,
                size: 17,
                head: true,
                x: b.x ?? 480,
                y: b.y ?? 100 + (rows * 40) / 2,
              },
            },
          ]);
        }
      }
      return { groups: view, repeatedPairs: out.repeatedPairs, tableId: id };
    });
  },
});
