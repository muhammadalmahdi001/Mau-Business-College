import { svc, f } from "../../core/define.mjs";
import { need, forbid, rng } from "../../core/util.mjs";
import { Doc } from "../../core/lib/crdt.mjs";
import { openDoc, canAccess, loadRecord, applyEdit, replica, DOC_RE } from "../../core/collab.mjs";
// Deterministic three-person concurrent editing session, delivered to every replica in a different order.
function simulate(seed) {
  const base = new Doc("base"),
    start = base.insertAt(0, "def main():\n    pass\n"),
    R = { alice: new Doc("alice"), bob: new Doc("bob"), carol: new Doc("carol") };
  for (const d of Object.values(R)) for (const o of start) d.apply(o);
  const out = { alice: [], bob: [], carol: [] };
  out.alice.push(...R.alice.insertAt(R.alice.text().indexOf("pass"), 'print("hi")  # ')); // alice and bob both edit the same line concurrently
  out.bob.push(
    ...R.bob.deleteAt(R.bob.text().indexOf("pass"), 4),
    ...R.bob.insertAt(R.bob.text().indexOf("\n    ") + 5, "return 42"),
  );
  out.carol.push(
    ...R.carol.insertAt(0, "# lab 7\n"),
    ...R.carol.insertAt(R.carol.length, "main()\n"),
  );
  const all = Object.values(out).flat(),
    r = rng(seed),
    orders = {};
  for (const [name, d] of Object.entries(R)) {
    const remote = Object.entries(out)
      .filter(([k]) => k !== name)
      .flatMap(([, v]) => v);
    const order = [...remote].sort(() => r() - 0.5);
    if (name === "carol") order.reverse();
    orders[name] = order.length;
    for (const o of order) d.apply(o);
  }
  const texts = Object.fromEntries(Object.entries(R).map(([k, d]) => [k, d.text()])),
    uniq = new Set(Object.values(texts));
  return {
    converged: uniq.size === 1,
    finalText: [...uniq][0],
    opsPerSite: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])),
    totalOps: all.length,
    pendingLeft: Object.values(R).reduce((s, d) => s + d.pending.length, 0),
    replicas: texts,
  };
}
export default svc({
  id: "SDL-302",
  lab: "SDLAB",
  title: "Real-time collaborative code editing (CRDT + WebSocket)",
  summary:
    "Several learners edit one shared document at once. Edits are conflict-free replicated (RGA text CRDT: operations commute, so every replica converges whatever order they arrive in, concurrent inserts at the same spot both survive, deletes are tombstones). The server speaks real WebSocket (RFC 6455) at /ws/collab?doc=ID&token=… for live sync and cursors, persists the operation log, enforces per-document access and rate limits, and this service also edits/reads documents over plain HTTP. The default run proves convergence with a scripted three-person concurrent session delivered in three different orders.",
  stateful: true,
  fields: [
    f("action", "text", "simulate", "simulate | open | edit | read | members", [
      "simulate",
      "open",
      "edit",
      "read",
      "members",
    ]),
    f("doc", "text", "lab7-main"),
    f("pos", "number", 0, "edit: visible position"),
    f("insert", "text", "", "edit: text to insert"),
    f("delete", "number", 0, "edit: characters to delete at pos"),
    f("open", "text", "no", "open: anyone signed in may join", ["no", "yes"]),
    f("member", "text", "", "members: user id to add"),
    f("seed", "number", 7),
  ],
  run(i, ctx) {
    if (i.action === "simulate") {
      const r = simulate(i.seed);
      return {
        ...r,
        liveEndpoint: "ws(s)://<host>/ws/collab?doc=<id>&token=<login token>[&create=1&open=1]",
        protocol: {
          hello: "server → client on connect: assigned site, current text and full op log",
          ops: 'both ways: {type:"ops", ops:[{t:"i",id:[counter,site],after:id|null,ch}|{t:"d",id}]}',
          cursor: '{type:"cursor", pos}',
          limits: "60,000 operations per document, 1 MB per message, 400-message burst",
        },
        note: "Operations carry Lamport ids; the server rejects an insert whose site is not the connection's assigned site. A deleted character stays as a tombstone so late concurrent edits anchored on it still land correctly.",
      };
    }
    need(DOC_RE.test(i.doc), "doc id must be 1-60 letters, digits, . _ -");
    if (i.action === "open") {
      const rec = openDoc(ctx.store, i.doc, ctx.user, { open: i.open === "yes" });
      forbid(canAccess(rec, ctx.user), "You are not a member of this document");
      const d = replica(rec);
      return {
        doc: rec.id,
        owner: rec.owner,
        open: rec.open,
        members: rec.members,
        rev: rec.rev,
        length: d.length,
        text: d.text(),
        ops: rec.ops.length,
      };
    }
    const rec = loadRecord(ctx.store, i.doc);
    need(rec, `no such document "${i.doc}": use action open first`, undefined);
    forbid(canAccess(rec, ctx.user), "You are not a member of this document");
    if (i.action === "read") {
      const d = replica(rec);
      return {
        doc: rec.id,
        rev: rec.rev,
        length: d.length,
        text: d.text(),
        ops: rec.ops.length,
        tombstones: d.count,
        members: rec.members,
      };
    }
    if (i.action === "members") {
      forbid(
        rec.owner === ctx.user.id || ["trainer", "admin"].includes(ctx.user.role),
        "Only the owner or staff can add members",
      );
      need(/^[\w.@-]{1,64}$/.test(i.member), "member id invalid");
      if (!rec.members.includes(i.member)) {
        rec.members.push(i.member);
        ctx.store.scope("collab").put(`doc:${i.doc}`, rec);
        ctx.audit("collab.member", i.doc, { member: i.member });
      }
      return { doc: rec.id, members: rec.members };
    }
    need(i.action === "edit", "unknown action");
    need(i.insert.length || i.delete, "edit needs insert text or a delete count");
    need(
      i.pos >= 0 &&
        Number.isInteger(i.pos) &&
        i.delete >= 0 &&
        Number.isInteger(i.delete) &&
        i.insert.length <= 5000,
      "pos/delete must be non-negative integers; insert max 5000 characters",
    );
    const r = applyEdit(ctx.store, i.doc, ctx.user, {
      pos: i.pos,
      insert: i.insert,
      del: i.delete,
    });
    ctx.audit("collab.edit", i.doc, { ops: r.ops });
    return { doc: i.doc, appliedOps: r.ops, text: r.text, length: [...r.text].length };
  },
});
