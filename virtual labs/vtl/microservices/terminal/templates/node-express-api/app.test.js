const test = require("node:test");
const assert = require("node:assert");
const { createApp } = require("./app");

test("create, read, delete a note", async () => {
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = await fetch(`${base}/notes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Hello" }),
  });
  assert.strictEqual(post.status, 201);
  const note = await post.json();
  assert.strictEqual((await fetch(`${base}/notes/${note.id}`)).status, 200);
  assert.strictEqual((await fetch(`${base}/notes/${note.id}`, { method: "DELETE" })).status, 204);
  assert.strictEqual((await fetch(`${base}/notes/${note.id}`)).status, 404);
  const bad = await fetch(`${base}/notes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.strictEqual(bad.status, 400);
  server.close();
});
