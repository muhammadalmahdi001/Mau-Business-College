import test from "node:test";
import assert from "node:assert/strict";
import { friendlyError } from "../../frontend/src/lib/api-errors.ts";

test("UX007: the server's own message wins, from {message} or the older {error}", () => {
  assert.equal(friendlyError(400, { message: "Pick a unit." }), "Pick a unit.");
  assert.equal(friendlyError(500, { error: "Database busy" }), "Database busy");
  assert.equal(friendlyError(400, { message: "   ", error: "Bad input" }), "Bad input");
});
test("UX007/UX015: no server text -> plain advice by status", () => {
  assert.match(friendlyError(0), /Can't reach the server/);
  assert.match(friendlyError(401), /Sign in again/);
  assert.match(friendlyError(403), /permission/);
  assert.match(friendlyError(403), /administrator/);
  assert.match(friendlyError(404), /couldn't find/);
  assert.match(friendlyError(409), /Reload/);
  assert.match(friendlyError(413), /too large/);
  assert.match(friendlyError(422), /isn't valid/);
  assert.match(friendlyError(429), /Wait a minute/);
  assert.match(friendlyError(503), /our side/);
  assert.match(friendlyError(418), /418/);
  assert.match(friendlyError(403, null), /permission/);
});
test("UX007: a non-string message is ignored, not printed as [object Object]", () => {
  assert.doesNotMatch(friendlyError(400, { message: { a: 1 } as unknown }), /object/);
});
