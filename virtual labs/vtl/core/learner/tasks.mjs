// Practical tasks: a trainer sets work (run these features, then reflect), the learner starts it,
// the platform checks the run log to see whether each requirement is genuinely met, the learner
// submits with a written reflection, and the trainer accepts it or asks for a revision.
// Completion is evidence-based: only successful runs made AFTER the learner pressed Start count.
import { VErr, forbid } from "../util.mjs";
import { cleanText, isFeatureId, needFeature, requireText, uid } from "./util.mjs";
import { allRuns } from "./runlog.mjs";
import { push } from "./notifications.mjs";

const shared = (store) => store.scope("learner-shared");
const mine = (store, userId) => store.scope(`learner:${userId}`);

export const STATUS = ["assigned", "started", "submitted", "revise", "accepted"];

// ---- trainer side ----
export function createTask(store, registry, trainer, body) {
  forbid(["trainer", "admin"].includes(trainer.role), "Trainer/admin only");
  const reqs = Array.isArray(body.requirements) ? body.requirements : [];
  if (!reqs.length) throw new VErr("A task needs at least one requirement");
  if (reqs.length > 12) throw new VErr("A task can have at most 12 requirements");
  const requirements = reqs.map((r) => {
    if (!isFeatureId(r.featureId)) throw new VErr(`Invalid feature id: ${r.featureId}`);
    needFeature(registry, r.featureId);
    const minRuns = Math.round(Number(r.minRuns ?? 1));
    if (!Number.isFinite(minRuns) || minRuns < 1 || minRuns > 50)
      throw new VErr("minRuns must be 1-50");
    return { featureId: r.featureId, minRuns, note: cleanText(r.note, 200, "requirement note") };
  });
  let due = null;
  if (body.due) {
    const t = Date.parse(body.due);
    if (!Number.isFinite(t)) throw new VErr("due must be a date/time");
    due = new Date(t).toISOString();
  }
  const mode = body.assignees === "all" || !body.assignees ? "all" : "list";
  const ids =
    mode === "list"
      ? [...new Set((Array.isArray(body.assignees) ? body.assignees : []).map(String))].slice(
          0,
          500,
        )
      : [];
  if (mode === "list" && !ids.length)
    throw new VErr('assignees must be "all" or a list of learner ids');
  const task = {
    id: uid("t_"),
    title: requireText(body.title, 120, "title"),
    brief: requireText(body.brief, 4000, "brief"),
    createdBy: trainer.id,
    createdAt: new Date().toISOString(),
    due,
    assignees: { mode, ids },
    requirements,
    reflectionMinChars: Math.round(
      Math.min(2000, Math.max(0, Number(body.reflectionMinChars ?? 80))),
    ),
    points: Math.round(Math.min(100, Math.max(1, Number(body.points ?? 100)))),
    status: "open",
  };
  const S = shared(store);
  S.put(`task:${task.id}`, task);
  S.put("task-index", [...(S.get("task-index") || []), task.id]);
  store.audit(trainer.id, "learner.task.create", task.id, {
    requirements: requirements.length,
    mode,
  });
  // notify explicit assignees straight away; "all" learners see it in their list and get a notice on first view
  for (const id of ids)
    push(store, id, {
      key: `task:${task.id}`,
      type: "task",
      title: `New task: ${task.title}`,
      body: due ? `Due ${due.slice(0, 10)}` : "",
      link: `#/tasks/${task.id}`,
    });
  return task;
}

export function allTasks(store) {
  const S = shared(store);
  return (S.get("task-index") || []).map((id) => S.get(`task:${id}`)).filter(Boolean);
}

export function getTask(store, id) {
  const t = shared(store).get(`task:${id}`);
  if (!t) throw new VErr("Task not found", undefined, 404);
  return t;
}

export function closeTask(store, trainer, id) {
  forbid(["trainer", "admin"].includes(trainer.role), "Trainer/admin only");
  const t = getTask(store, id);
  t.status = "closed";
  shared(store).put(`task:${id}`, t);
  store.audit(trainer.id, "learner.task.close", id, {});
  return t;
}

export const isAssigned = (task, userId) =>
  task.assignees.mode === "all" || task.assignees.ids.includes(userId);

// ---- learner side ----
export const getState = (store, userId, taskId) =>
  mine(store, userId).get(`taskstate:${taskId}`) || {
    status: "assigned",
    startedAt: null,
    submittedAt: null,
    reflection: "",
    feedback: [],
    evidence: [],
  };

/** Which requirements are met by successful runs after `since`. */
export function evaluate(task, runs, since) {
  const reqs = task.requirements.map((r) => {
    const have = since
      ? runs.filter((x) => x.ok && x.featureId === r.featureId && x.at >= since).length
      : 0;
    return { featureId: r.featureId, need: r.minRuns, have, met: have >= r.minRuns, note: r.note };
  });
  return {
    requirements: reqs,
    met: reqs.filter((r) => r.met).length,
    total: reqs.length,
    allMet: reqs.every((r) => r.met),
  };
}

export function view(store, userId, task, now = new Date()) {
  const state = getState(store, userId, task.id);
  const progress = evaluate(task, allRuns(store, userId), state.startedAt);
  const dueMs = task.due ? Date.parse(task.due) : null;
  return {
    ...task,
    state: { ...state },
    progress,
    overdue: !!dueMs && dueMs < now.getTime() && !["submitted", "accepted"].includes(state.status),
    dueInHours: dueMs ? Math.round((dueMs - now.getTime()) / 3600000) : null,
  };
}

export function listForLearner(store, user, now = new Date()) {
  return allTasks(store)
    .filter((t) => t.status === "open" || getState(store, user.id, t.id).status !== "assigned")
    .filter((t) => isAssigned(t, user.id))
    .map((t) => view(store, user.id, t, now))
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
}

export function start(store, user, taskId, now = new Date()) {
  const task = getTask(store, taskId);
  forbid(isAssigned(task, user.id), "This task is not assigned to you");
  if (task.status !== "open") throw new VErr("This task is closed", undefined, 409);
  const S = mine(store, user.id);
  const st = getState(store, user.id, taskId);
  if (["submitted", "accepted"].includes(st.status))
    throw new VErr(`Task is already ${st.status}`, undefined, 409);
  if (!st.startedAt) st.startedAt = now.toISOString();
  if (st.status === "assigned") st.status = "started";
  S.put(`taskstate:${taskId}`, st);
  store.audit(user.id, "learner.task.start", taskId, {});
  return view(store, user.id, task, now);
}

export function submit(store, user, taskId, reflection, now = new Date()) {
  const task = getTask(store, taskId);
  forbid(isAssigned(task, user.id), "This task is not assigned to you");
  const S = mine(store, user.id);
  const st = getState(store, user.id, taskId);
  if (!st.startedAt) throw new VErr("Start the task before submitting it", undefined, 409);
  if (["submitted", "accepted"].includes(st.status))
    throw new VErr(`Task is already ${st.status}`, undefined, 409);
  const runs = allRuns(store, user.id);
  const ev = evaluate(task, runs, st.startedAt);
  if (!ev.allMet) {
    const missing = ev.requirements
      .filter((r) => !r.met)
      .map((r) => `${r.featureId} (${r.have}/${r.need})`);
    throw new VErr(`Not every requirement is met yet: ${missing.join(", ")}`, { missing }, 422);
  }
  const text = cleanText(reflection, 4000, "reflection");
  if (text.length < task.reflectionMinChars)
    throw new VErr(
      `Your reflection needs at least ${task.reflectionMinChars} characters (you wrote ${text.length})`,
    );
  const evidence = task.requirements.flatMap((r) =>
    runs
      .filter((x) => x.ok && x.featureId === r.featureId && x.at >= st.startedAt)
      .slice(-r.minRuns)
      .map((x) => ({ runId: x.id, featureId: x.featureId, at: x.at })),
  );
  st.status = "submitted";
  st.submittedAt = now.toISOString();
  st.reflection = text;
  st.evidence = evidence;
  st.late = !!task.due && st.submittedAt > task.due;
  S.put(`taskstate:${taskId}`, st);
  store.audit(user.id, "learner.task.submit", taskId, { late: st.late, evidence: evidence.length });
  push(store, task.createdBy, {
    key: `sub:${taskId}:${user.id}:${st.submittedAt}`,
    type: "review",
    title: `Submission: ${task.title}`,
    body: `${user.name} submitted`,
    link: "",
  });
  return view(store, user.id, task, now);
}

// ---- trainer review ----
export function submissionsFor(store, trainer, taskId) {
  forbid(["trainer", "admin"].includes(trainer.role), "Trainer/admin only");
  const task = getTask(store, taskId);
  const out = [];
  for (const ns of store.namespaces("learner:")) {
    const userId = ns.slice("learner:".length);
    const st = store.scope(ns).get(`taskstate:${taskId}`);
    if (!st) continue;
    out.push({
      learnerId: userId,
      ...st,
      progress: evaluate(task, allRuns(store, userId), st.startedAt),
    });
  }
  return {
    task,
    submissions: out.sort((a, b) =>
      String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")),
    ),
  };
}

export function review(
  store,
  trainer,
  taskId,
  learnerId,
  { decision, comment, score },
  now = new Date(),
) {
  forbid(["trainer", "admin"].includes(trainer.role), "Trainer/admin only");
  if (!["accept", "revise"].includes(decision))
    throw new VErr('decision must be "accept" or "revise"');
  const task = getTask(store, taskId);
  const S = mine(store, learnerId);
  const st = S.get(`taskstate:${taskId}`);
  if (!st || st.status !== "submitted")
    throw new VErr("Nothing awaiting review for that learner", undefined, 409);
  const text = cleanText(comment, 2000, "comment");
  if (decision === "revise" && !text)
    throw new VErr("Say what needs to change when asking for a revision");
  const pts =
    decision === "accept"
      ? Math.round(Math.min(task.points, Math.max(0, Number(score ?? task.points))))
      : null;
  st.status = decision === "accept" ? "accepted" : "revise";
  st.feedback = [
    ...(st.feedback || []),
    { at: now.toISOString(), by: trainer.id, decision, comment: text, score: pts },
  ];
  if (decision === "accept") {
    st.score = pts;
    st.onTime = !st.late;
  } else {
    st.submittedAt = null;
  }
  S.put(`taskstate:${taskId}`, st);
  store.audit(trainer.id, "learner.task.review", taskId, { learnerId, decision });
  push(store, learnerId, {
    key: `fb:${taskId}:${st.feedback.length}`,
    type: "feedback",
    title: decision === "accept" ? `Accepted: ${task.title}` : `Revision requested: ${task.title}`,
    body: text.slice(0, 160),
    link: `#/tasks/${taskId}`,
  });
  return st;
}

/** Counts for XP: accepted tasks and how many were on time. */
export function acceptedCounts(store, userId) {
  const S = mine(store, userId);
  let accepted = 0;
  let onTime = 0;
  for (const k of S.keys("taskstate:")) {
    const st = S.get(k);
    if (st.status === "accepted") {
      accepted++;
      if (st.onTime) onTime++;
    }
  }
  return { accepted, onTime };
}
