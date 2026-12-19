const test = require("node:test");
const assert = require("node:assert");
const { createApp } = require("./app");

test("todo API: list, add, validate, toggle", async () => {
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/todos`)).status, 200);
    const add = await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "x" }),
    });
    assert.equal(add.status, 201);
    assert.equal(
      (
        await fetch(`${base}/api/todos`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
      400,
    );
    assert.equal(
      (await (await fetch(`${base}/api/todos/2`, { method: "PATCH" })).json()).done,
      true,
    );
  } finally {
    server.close();
  }
});
