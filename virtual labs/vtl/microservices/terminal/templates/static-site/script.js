const form = document.getElementById("form");
const input = document.getElementById("item");
const list = document.getElementById("list");
const saved = JSON.parse(localStorage.getItem("tasks") || "[]");

function render() {
  list.innerHTML = "";
  saved.forEach((t, i) => {
    const li = document.createElement("li");
    li.textContent = t.text;
    li.className = t.done ? "done" : "";
    li.onclick = () => {
      t.done = !t.done;
      save();
    };
    list.append(li);
  });
}
function save() {
  localStorage.setItem("tasks", JSON.stringify(saved));
  render();
}
form.onsubmit = (e) => {
  e.preventDefault();
  saved.push({ text: input.value, done: false });
  input.value = "";
  save();
};
render();
