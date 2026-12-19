// Help requests: a learner asks a trainer a question about a feature (optionally attaching the inputs
// of a specific run), the trainer answers, and the conversation stays in one thread.
// Trainers read a shared queue; there is no push to trainers because this build has no trainer-to-class
// assignment, so a trainer sees every open request.
import { VErr, forbid } from "../util.mjs";
import { allRuns, getRun } from "./runlog.mjs";
import { push } from "./notifications.mjs";
import { cleanText, needFeature, requireText, uid } from "./util.mjs";

const shared = (store) => store.scope("learner-shared");
const MAX_OPEN = 5;
const isStaff = (u) => ["trainer", "admin"].includes(u.role);

const index = (store) => shared(store).get("help-index") || [];
const get = (store, id) => {
  const r = shared(store).get(`help:${id}`);
  if (!r) throw new VErr("Help request not found", undefined, 404);
  return r;
};
const save = (store, r) => shared(store).put(`help:${r.id}`, r);

export function create(store, registry, user, body, now = new Date()) {
  const open = index(store)
    .map((id) => shared(store).get(`help:${id}`))
    .filter((r) => r && r.learnerId === user.id && r.status !== "closed");
  if (open.length >= MAX_OPEN)
    throw new VErr(
      `You already have ${MAX_OPEN} open requests. Close one you no longer need first.`,
      undefined,
      429,
    );
  const question = requireText(body.question, 2000, "question");
  if (question.length < 10)
    throw new VErr("Please say a little more (at least 10 characters) so your trainer can help.");
  let featureId = null;
  if (body.featureId) featureId = needFeature(registry, body.featureId).id;
  let context = null;
  if (body.runId) {
    const run = getRun(store, user.id, body.runId);
    if (!run) throw new VErr("That run is no longer in your history", undefined, 404);
    featureId = featureId || run.featureId;
    context = {
      runId: run.id,
      featureId: run.featureId,
      at: run.at,
      ok: run.ok,
      input: run.input,
      error: run.error || null,
    };
  } else if (featureId) {
    const last = allRuns(store, user.id)
      .filter((r) => r.featureId === featureId)
      .slice(-1)[0];
    if (last && body.attachLast)
      context = {
        runId: last.id,
        featureId,
        at: last.at,
        ok: last.ok,
        input: last.input,
        error: last.error || null,
      };
  }
  const r = {
    id: uid("h_"),
    learnerId: user.id,
    learnerName: user.name,
    featureId,
    context,
    status: "open",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    messages: [{ at: now.toISOString(), by: user.id, role: "learner", text: question }],
  };
  save(store, r);
  shared(store).put("help-index", [...index(store), r.id]);
  store.audit(user.id, "learner.help.create", r.id, { featureId });
  return r;
}

export function listMine(store, user) {
  return index(store)
    .map((id) => shared(store).get(`help:${id}`))
    .filter((r) => r && r.learnerId === user.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(summary);
}

export function summary(r) {
  const last = r.messages[r.messages.length - 1];
  return {
    id: r.id,
    learnerId: r.learnerId,
    learnerName: r.learnerName,
    featureId: r.featureId,
    status: r.status,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    messages: r.messages.length,
    lastBy: last.role,
    preview: last.text.slice(0, 140),
    question: r.messages[0].text.slice(0, 140),
  };
}

export function view(store, user, id) {
  const r = get(store, id);
  forbid(r.learnerId === user.id || isStaff(user), "That request belongs to another learner");
  return r;
}

export function learnerReply(store, user, id, text, now = new Date()) {
  const r = get(store, id);
  forbid(r.learnerId === user.id, "That request belongs to another learner");
  if (r.status === "closed")
    throw new VErr("This request is closed. Open a new one.", undefined, 409);
  const msg = requireText(text, 2000, "message");
  r.messages.push({ at: now.toISOString(), by: user.id, role: "learner", text: msg });
  r.status = "open";
  r.updatedAt = now.toISOString();
  save(store, r);
  return r;
}

export function close(store, user, id, now = new Date()) {
  const r = get(store, id);
  forbid(r.learnerId === user.id || isStaff(user), "That request belongs to another learner");
  r.status = "closed";
  r.updatedAt = now.toISOString();
  save(store, r);
  return r;
}

// ---- trainer side ----
export function queue(store, user, status = "open") {
  forbid(isStaff(user), "Trainer/admin only");
  return index(store)
    .map((id) => shared(store).get(`help:${id}`))
    .filter((r) => r && (status === "all" || r.status === status))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .map(summary);
}

export function trainerReply(store, user, id, text, now = new Date()) {
  forbid(isStaff(user), "Trainer/admin only");
  const r = get(store, id);
  if (r.status === "closed") throw new VErr("This request is closed", undefined, 409);
  const msg = requireText(cleanText(text, 3000, "reply"), 3000, "reply");
  r.messages.push({ at: now.toISOString(), by: user.id, role: "trainer", text: msg });
  r.status = "answered";
  r.updatedAt = now.toISOString();
  save(store, r);
  store.audit(user.id, "learner.help.reply", r.id, { learnerId: r.learnerId });
  push(store, r.learnerId, {
    key: `help:${r.id}:${r.messages.length}`,
    type: "feedback",
    title: `${user.name} replied to your question`,
    body: msg.slice(0, 140),
    link: `#/help-requests/${r.id}`,
  });
  return r;
}
