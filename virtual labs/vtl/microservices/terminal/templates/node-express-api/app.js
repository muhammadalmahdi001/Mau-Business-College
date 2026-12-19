const express = require("express");

function createApp() {
  const app = express();
  const notes = new Map();
  let next = 1;
  app.use(express.json({ limit: "10kb" }));

  app.get("/notes", (_req, res) => res.json([...notes.values()]));
  app.post("/notes", (req, res) => {
    const { title, body = "" } = req.body || {};
    if (typeof title !== "string" || !title.trim())
      return res.status(400).json({ error: "title is required" });
    const note = { id: next++, title: title.trim(), body: String(body) };
    notes.set(note.id, note);
    res.status(201).json(note);
  });
  app.get("/notes/:id", (req, res) => {
    const n = notes.get(Number(req.params.id));
    return n ? res.json(n) : res.status(404).json({ error: "not found" });
  });
  app.delete("/notes/:id", (req, res) =>
    notes.delete(Number(req.params.id))
      ? res.status(204).end()
      : res.status(404).json({ error: "not found" }),
  );
  return app;
}
module.exports = { createApp };
