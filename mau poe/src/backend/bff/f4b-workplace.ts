import {
  addLog,
  completion,
  logbook,
  overview,
  recordPlacement,
  removeLog,
  submitReflection,
  tasks,
  addTask,
  workplaceDates,
} from "./f4b/workplace";
import {
  addExperience,
  advanceRpl,
  attachEvidence,
  declareRpl,
  detachEvidence,
  removeExperience,
  rplOverview,
} from "./f4b/rpl";
import {
  appealDetail,
  appealQueue,
  appealable,
  decideAppeal,
  fileAppeal,
  listAppeals,
  takeAppeal,
  withdrawAppeal,
} from "./f4b/appeals";
import {
  confirmTask,
  disputeLog,
  recordFinalReport,
  signLog,
  supervisionLearner,
  supervisionOverview,
} from "./f4b/supervision";
import { dispatch, type RouteModule } from "./dash-kit";
import type { NavEntry, Persona } from "./personas";

/** Stream B: workplace, recognition of prior learning and appeals. Role checks live in the loaders. */
export const NAV_F4: Partial<Record<Persona, NavEntry[]>> = {
  learner: [
    {
      id: "rpl",
      route: "/rpl",
      icon: "document-check",
      labelKey: "nav4b.rpl",
      since: "F4",
      after: "workplace",
    },
    {
      id: "appeals",
      route: "/appeals",
      icon: "flag",
      labelKey: "nav4b.appeals",
      since: "F4",
      after: "rpl",
    },
  ],
  trainer: [
    {
      id: "supervision",
      route: "/supervision",
      icon: "briefcase",
      labelKey: "nav4b.supervision",
      since: "F4",
      after: "learners",
    },
  ],
  coordinator: [
    {
      id: "appeals",
      route: "/appeals",
      icon: "flag",
      labelKey: "nav4b.appeals_queue",
      since: "F4",
      countKey: "appeals",
      after: "assessors",
    },
  ],
};

export const routes: RouteModule = (input) =>
  dispatch(input, [
    ["GET", "/workplace/overview", ({ input: i }) => overview(i.c)],
    [
      "POST",
      "/workplace/placement",
      async ({ input: i }) => recordPlacement(i.c, await i.body()),
      201,
    ],
    ["GET", "/workplace/logbook", ({ input: i }) => logbook(i.c, i.query)],
    ["POST", "/workplace/logbook", async ({ input: i }) => addLog(i.c, await i.body()), 201],
    ["POST", "/workplace/logbook/:id/remove", ({ params, input: i }) => removeLog(i.c, params.id)],
    ["GET", "/workplace/tasks", ({ input: i }) => tasks(i.c)],
    ["POST", "/workplace/tasks", async ({ input: i }) => addTask(i.c, await i.body()), 201],
    [
      "POST",
      "/workplace/reflection",
      async ({ input: i }) => submitReflection(i.c, await i.body()),
    ],
    ["GET", "/workplace/completion", ({ input: i }) => completion(i.c)],
    ["GET", "/workplace/dates", ({ input: i }) => workplaceDates(i.c)],

    ["GET", "/rpl", ({ input: i }) => rplOverview(i.c)],
    ["POST", "/rpl", async ({ input: i }) => declareRpl(i.c, await i.body()), 201],
    ["POST", "/rpl/experience", async ({ input: i }) => addExperience(i.c, await i.body()), 201],
    [
      "POST",
      "/rpl/experience/:id/remove",
      ({ params, input: i }) => removeExperience(i.c, params.id),
    ],
    ["POST", "/rpl/evidence", async ({ input: i }) => attachEvidence(i.c, await i.body())],
    ["POST", "/rpl/evidence/:id/remove", ({ params, input: i }) => detachEvidence(i.c, params.id)],
    ["POST", "/rpl/advance", async ({ input: i }) => advanceRpl(i.c, await i.body())],

    ["GET", "/appeals", ({ input: i }) => listAppeals(i.c)],
    ["GET", "/appeals/eligible", ({ input: i }) => appealable(i.c)],
    ["POST", "/appeals", async ({ input: i }) => fileAppeal(i.c, await i.body()), 201],
    ["GET", "/appeals/queue", ({ input: i }) => appealQueue(i.c)],
    ["GET", "/appeals/:id", ({ params, input: i }) => appealDetail(i.c, params.id)],
    ["POST", "/appeals/:id/withdraw", ({ params, input: i }) => withdrawAppeal(i.c, params.id)],
    ["POST", "/appeals/:id/take", ({ params, input: i }) => takeAppeal(i.c, params.id)],
    [
      "POST",
      "/appeals/:id/decide",
      async ({ params, input: i }) => decideAppeal(i.c, params.id, await i.body()),
    ],

    ["GET", "/supervision/overview", ({ input: i }) => supervisionOverview(i.c)],
    [
      "GET",
      "/supervision/learners/:id",
      ({ params, input: i }) => supervisionLearner(i.c, params.id),
    ],
    ["POST", "/supervision/logs/:id/sign", ({ params, input: i }) => signLog(i.c, params.id)],
    [
      "POST",
      "/supervision/logs/:id/dispute",
      async ({ params, input: i }) => disputeLog(i.c, params.id, await i.body()),
    ],
    [
      "POST",
      "/supervision/tasks/:id/confirm",
      ({ params, input: i }) => confirmTask(i.c, params.id),
    ],
    [
      "POST",
      "/supervision/learners/:id/final-report",
      ({ params, input: i }) => recordFinalReport(i.c, params.id),
    ],
  ]);
