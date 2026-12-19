const express = require('express');
const path = require('path');

function createApp() {
  const app = express();
  const todos = [{ id: 1, text: 'Open the preview', done: true }];
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/api/todos', (req, res) => res.json(todos));
  app.post('/api/todos', (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required' });
    const todo = { id: todos.length + 1, text, done: false };
    todos.push(todo);
    res.status(201).json(todo);
  });
  app.patch('/api/todos/:id', (req, res) => {
    const t = todos.find((x) => x.id === Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'not found' });
    t.done = !t.done;
    res.json(t);
  });
  return app;
}
module.exports = { createApp };
