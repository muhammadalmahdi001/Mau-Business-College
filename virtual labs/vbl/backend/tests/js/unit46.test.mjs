import test from "node:test";
import assert from "node:assert/strict";
import * as h from "../../vbl/static/app/helpers46.js";

test("devices: a label with a slash cannot be addressed", () => {
  assert.equal(h.canAddressDevice("Test laptop"), true);
  assert.equal(h.canAddressDevice("a/b"), false);
  assert.equal(h.canAddressDevice("(unlabelled)"), false);
  const r = h.deviceRows([
    { device: "x", active: 2, trusted: 1 },
    { device: "y", active: 0 },
  ]);
  assert.deepEqual(
    r.map((d) => [d.live, d.trusted]),
    [
      [true, true],
      [false, false],
    ],
  );
});
test("api key scopes: picks, extras, bad scope, none", () => {
  assert.deepEqual(
    h.scopesFromForm({
      "scope-sales": "read",
      "scope-hr": "write",
      scopes_text: "ai:read, sales:read",
    }),
    ["sales:read", "hr:write", "ai:read"],
  );
  assert.throws(() => h.scopesFromForm({ scopes_text: "nope:read" }), /not a scope/);
  assert.throws(() => h.scopesFromForm({}), /at least one/);
  assert.equal(h.expiryDays(""), undefined);
  assert.equal(h.expiryDays("30"), 30);
  assert.throws(() => h.expiryDays("0"));
});
test("key state", () => {
  const now = Date.parse("2026-10-13T00:00:00Z");
  assert.equal(h.keyState({ revoked_at: "x" }, now).id, "revoked");
  assert.equal(h.keyState({ expires_at: "2026-10-01T00:00:00Z" }, now).id, "expired");
  assert.equal(h.keyState({ expires_at: "2026-10-15T00:00:00Z" }, now).id, "soon");
  assert.equal(h.keyState({}, now).id, "active");
});
test("periods: actions by stage and permission, lock-through candidates", () => {
  const p = (stage, end) => ({
    stage,
    status: stage === "OPEN" ? "OPEN" : "CLOSED",
    end_date: end,
  });
  assert.deepEqual(
    h.periodActions(p("OPEN"), { staff: true }).map((a) => a.act),
    ["close"],
  );
  assert.deepEqual(
    h.periodActions(p("CLOSED"), { staff: true }).map((a) => a.act),
    ["reopen", "lock"],
  );
  assert.deepEqual(h.periodActions(p("LOCKED"), { staff: true }), []);
  assert.deepEqual(
    h.periodActions(p("LOCKED"), { staff: true, canUnlock: true }).map((a) => a.act),
    ["unlock"],
  );
  assert.deepEqual(h.periodActions(p("OPEN"), { staff: false }), []);
  assert.equal(h.periodStage({ status: "CLOSED" }), "CLOSED");
  assert.deepEqual(
    h.lockableThrough(
      [p("CLOSED", "2026-01-31"), p("OPEN", "2026-02-28"), p("CLOSED", "2026-03-31")],
      "2026-02-28",
    ).length,
    1,
  );
  assert.match(h.reasonProblem(" "), /reason/);
  assert.equal(h.reasonProblem("", { required: false }), "");
});
test("transfers and obsolete stock", () => {
  assert.deepEqual(h.transferNext("REQUESTED"), [["send", "Send"]]);
  assert.deepEqual(h.transferNext("RECEIVED"), []);
  assert.throws(
    () => h.transferBody({ product: "p", qty: "1", from_warehouse: "a", to_warehouse: "a" }),
    /different/,
  );
  assert.throws(
    () => h.transferBody({ product: "p", qty: "0", from_warehouse: "a", to_warehouse: "b" }),
    /Quantity/,
  );
  assert.deepEqual(
    h.transferBody({ product: "p", qty: "3", from_warehouse: "a", to_warehouse: "b" }).qty,
    3,
  );
  assert.equal(h.idleDaysProblem("180"), "");
  assert.notEqual(h.idleDaysProblem("0"), "");
});
test("role change checks", () => {
  const me = { user_id: "m", role: "institution_admin" },
    u = { id: "u", role: "student" };
  assert.match(
    h.roleChangeProblem({ me, user: { id: "m", role: "x" }, role: "trainer", reason: "r" }),
    /own role/,
  );
  assert.match(h.roleChangeProblem({ me, user: u, role: "student", reason: "r" }), /already/);
  assert.match(
    h.roleChangeProblem({ me, user: u, role: "institution_admin", reason: "r" }),
    /platform administrator/,
  );
  assert.match(h.roleChangeProblem({ me, user: u, role: "trainer", reason: "" }), /reason/);
  assert.equal(h.roleChangeProblem({ me, user: u, role: "trainer", reason: "ok" }), "");
  assert.equal(h.roleChoices(me).includes("institution_admin"), false);
  assert.equal(h.roleChoices({ role: "platform_admin" }).includes("institution_admin"), true);
});
test("org edits: no loops offered, only changes sent", () => {
  const s = [
    {
      id: "d1",
      name: "A",
      parent_id: null,
      positions: [
        { id: "p1", title: "H" },
        { id: "p2", title: "C", reports_to: "p1" },
      ],
    },
    { id: "d2", name: "B", parent_id: "d1", positions: [] },
    { id: "d3", name: "C", parent_id: "d2", positions: [] },
  ];
  assert.deepEqual(
    h.parentChoices(s, "d1").map((d) => d.id),
    [],
  );
  assert.deepEqual(
    h.parentChoices(s, "d3").map((d) => d.id),
    ["d1", "d2"],
  );
  assert.deepEqual(
    h.reportsToChoices(s, "p1").map((p) => p.id),
    [],
  );
  assert.deepEqual(
    h.changedFields({ name: "A", parent_id: "d1" }, { name: "A", parent_id: null }),
    { parent_id: null },
  );
  assert.deepEqual(
    h.changedFields({ name: "A", parent_id: null }, { name: "A", parent_id: "" }),
    {},
  );
});
test("sign-off and AI bodies", () => {
  assert.throws(
    () =>
      h.signoffBody({
        from_date: "2026-01-01",
        to_date: "2026-02-01",
        decision: "CHANGES_REQUESTED",
        note: "",
      }),
    /what needs/,
  );
  assert.deepEqual(
    h.signoffBody({
      from_date: "2026-01-01",
      to_date: "2026-02-01",
      decision: "APPROVED",
      note: "",
    }),
    { from_date: "2026-01-01", to_date: "2026-02-01", decision: "APPROVED" },
  );
  assert.throws(
    () => h.signoffBody({ from_date: "2026-03-01", to_date: "2026-02-01", decision: "APPROVED" }),
    /not end before/,
  );
  assert.equal(
    h.failingChecks({
      checks: [
        { item: "a", ok: true },
        { item: "b", ok: false },
      ],
    }).length,
    1,
  );
  assert.deepEqual(h.killBody(true), { enabled: true });
  assert.throws(() => h.killBody(false, " "), /reason/);
  assert.notEqual(h.flagProblem(""), "");
  assert.equal(h.flagProblem("wrong figure"), "");
});
test("attachment: actions, record moves, ratings, gaps", () => {
  assert.deepEqual(
    h.placementActions("PROPOSED", "trainer").map((a) => a.act),
    ["approve", "cancel"],
  );
  assert.deepEqual(
    h.placementActions("PROPOSED", "student").map((a) => a.act),
    ["cancel"],
  );
  assert.deepEqual(h.placementActions("ACTIVE", "student"), []);
  assert.deepEqual(
    h.placementActions("ACTIVE", "trainer").map((a) => a.act),
    ["complete", "cancel"],
  );
  assert.deepEqual(
    h.recordMoves("logbook_entry", "SUBMITTED", "employer_supervisor").map((m) => m.text),
    ["Sign off", "Return for changes"],
  );
  assert.deepEqual(h.recordMoves("logbook_entry", "SUBMITTED", "student"), []);
  assert.equal(
    h.recordMoves("placement_task", "SUBMITTED", "trainer").find((m) => m.text === "Reject").reason,
    true,
  );
  assert.equal(h.movePath("tasks/{id}/verify", "a b"), "tasks/a%20b/verify");
  assert.deepEqual(h.parseRatings("Punctuality, 4\nTeamwork: 5"), [
    { criterion: "Punctuality", rating: 4 },
    { criterion: "Teamwork", rating: 5 },
  ]);
  assert.throws(() => h.parseRatings("Punctuality, 9"), /Line 1/);
  assert.throws(() => h.parseRatings(""), /at least one/);
  const gaps = h.summaryGaps({
    assessment_submitted: false,
    incidents: { REPORTED: 1 },
    tasks: { SUBMITTED: 2, VERIFIED: 1 },
    logbook: {},
    feedback_submitted: false,
  });
  assert.equal(gaps.length, 5);
  assert.equal(
    h.summaryGaps({
      assessment_submitted: true,
      incidents: { RESOLVED: 1 },
      tasks: { VERIFIED: 1 },
      logbook: { SIGNED_OFF: 2 },
      feedback_submitted: true,
    }).length,
    0,
  );
  assert.equal(h.verifiedShare({ hours_logged: 8, hours_verified: 2 }), 25);
  assert.deepEqual(
    h
      .pendingMoves({ kind: "placement_task", can_move_to: ["VERIFIED", "REJECTED"] })
      .map((m) => m.text),
    ["Verify", "Reject"],
  );
  assert.equal(
    h.groupPending({ pending: [{ placement: "a" }, { placement: "b" }, { placement: "a" }] })
      .length,
    2,
  );
});
test("placement and supervisor-account forms", () => {
  assert.throws(
    () =>
      h.placementBody({
        student: "s",
        employer: "e",
        start_date: "2026-02-01",
        end_date: "2026-01-01",
      }),
    /cannot end/,
  );
  assert.equal(
    h.placementBody({
      student: "s",
      employer: "e",
      start_date: "2026-01-01",
      end_date: "2026-02-01",
      hours_per_week: 40,
    }).hours_per_week,
    40,
  );
  assert.equal(h.passwordProblem("Sup3rSecretPw"), "");
  assert.notEqual(h.passwordProblem("short"), "");
  assert.notEqual(h.noteProblem("x".repeat(301)), "");
  assert.equal(h.noteProblem("ok"), "");
  assert.notEqual(h.renameProblem({ id: "1", name: "Cash" }, "Cash", []), "");
  assert.notEqual(
    h.renameProblem({ id: "1", name: "Cash" }, "bank", [{ id: "2", name: "Bank" }]),
    "",
  );
});
