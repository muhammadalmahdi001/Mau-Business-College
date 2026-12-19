const list = document.getElementById("list");
async function load() {
  const todos = await (await fetch("/api/todos")).json();
  list.innerHTML = "";
  for (const t of todos) {
    const li = document.createElement("li");
    li.textContent = t.text;
    li.className = t.done ? "done" : "";
    li.onclick = async () => {
      await fetch(`/api/todos/${t.id}`, { method: "PATCH" });
      load();
    };
    list.append(li);
  }
}
document.getElementById("f").onsubmit = async (e) => {
  e.preventDefault();
  const t = document.getElementById("t");
  await fetch("/api/todos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: t.value }),
  });
  t.value = "";
  load();
};
load();
