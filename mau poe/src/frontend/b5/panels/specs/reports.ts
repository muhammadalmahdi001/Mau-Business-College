import { bool, json, list, num, panel, sel, text, date } from "../../kit/dsl";
const G = "Reports";
export const REPORTS = [
  panel(
    "POE-REP-002",
    G,
    "Trainer dashboard",
    "Learners of a trainer with progress, inactivity and risk flags.",
    [
      text("trainerId", "Trainer"),
      num("inactiveDays", "Inactive after (days)", { default: 14 }),
      num("riskDays", "At risk after (days)", { default: 30 }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-REP-011",
    G,
    "Overdue reviews",
    "Reviews past their due date, by assessor and programme.",
    [
      text("assessorId", "Assessor"),
      text("programmeId", "Programme"),
      num("minDaysLate", "At least this many days late", { default: 0 }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-REP-015",
    G,
    "Appeal outcomes",
    "Counts and times for appeals in a period; small groups are suppressed.",
    [
      date("from", "From", { required: true, default: "2026-01-01" }),
      date("to", "To", { required: true, default: "2026-12-31" }),
      num("targetDays", "Target days"),
      num("suppressBelow", "Suppress below", { default: 5 }),
    ],
  ),
  panel(
    "POE-REP-017",
    G,
    "Workplace evidence coverage",
    "How many learners in a programme have enough workplace evidence, over enough weeks.",
    [
      text("programmeId", "Programme", { required: true, default: "PRG1" }),
      num("minItems", "Minimum items", { required: true, default: 3 }),
      num("minWeeks", "Minimum weeks"),
      bool("requireSupervisorSource", "Supervisor-sourced only", { default: false }),
    ],
  ),
  panel(
    "POE-REP-018",
    G,
    "Virtual Business Lab coverage",
    "Whether each learner has the required kinds of simulated evidence.",
    [
      text("programmeId", "Programme", { required: true, default: "PRG1" }),
      list("requiredKinds", "Required kinds", { required: true, default: "simulation" }),
      num("minPerKind", "Minimum per kind", { default: 1 }),
    ],
  ),
  panel(
    "POE-REP-025",
    G,
    "Privacy-safe aggregates",
    "Groups records and hides any group smaller than the minimum.",
    [
      json("records", "Records", [
        { programme: "PRG1", outcome: "competent" },
        { programme: "PRG1", outcome: "competent" },
        { programme: "PRG2", outcome: "not_yet" },
      ]),
      list("groupBy", "Group by", { required: true, default: "programme" }),
      num("minCell", "Hide groups smaller than", { default: 2 }),
    ],
  ),
];
void sel;
