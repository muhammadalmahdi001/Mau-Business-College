// The form engine: one editor per kind of input, so nobody has to type raw JSON for ordinary data.
// Every editor offers markup (as text, because the page forbids inline styles), bind(el) and get(), which returns the value or throws a plain-language error.
import { html, raw, esc, $, $$, nextId } from "./html.js";
import { humanize } from "./labels.js";

const typeOf = (vals) => {
  const have = vals.filter((x) => x !== null && x !== undefined && x !== ""),
    v = have[0];
  if (new Set(have.map((x) => typeof x)).size > 1) return "mixed";
  return typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string";
};
const loose = (x) => (typeof x === "string" && /^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : x); // a column that mixes numbers and text keeps the numbers as numbers
const num = (s, what) => {
  const t = String(s).trim();
  const n = Number(t);
  if (t === "" || !Number.isFinite(n)) throw new Error(`${what} must be a number.`);
  return n;
};
const shell = (f, inner, { legend = false, hint = "" } = {}) =>
  legend
    ? html`<fieldset class="field editor" data-field="${f.name}">
        <legend>${f.label}</legend>
        ${hint ? html`<p class="hint">${hint}</p>` : ""}${inner}
        <p class="field-error" role="alert" hidden></p>
      </fieldset>`
    : html`<div class="field" data-field="${f.name}">
        ${inner}${hint ? html`<p class="hint">${hint}</p>` : ""}
        <p class="field-error" role="alert" hidden></p>
      </div>`;

const simple = {
  text(f, v) {
    const id = nextId();
    let el;
    return {
      markup: shell(
        f,
        html`<label for="${id}">${f.label}</label
          ><input
            id="${id}"
            type="text"
            value="${v ?? ""}"
            autocomplete="off"
            spellcheck="false"
          />`,
        { hint: f.hint },
      ),
      bind: (r) => {
        el = $("input", r);
      },
      get: () => el.value,
    };
  },
  number(f, v) {
    const id = nextId();
    let el;
    return {
      markup: shell(
        f,
        html`<label for="${id}">${f.label}</label
          ><input id="${id}" type="number" step="any" inputmode="decimal" value="${v ?? ""}" />`,
        { hint: f.hint },
      ),
      bind: (r) => {
        el = $("input", r);
      },
      get: () => num(el.value, f.label),
    };
  },
  select(f, v) {
    const id = nextId();
    let el;
    return {
      markup: shell(
        f,
        html`<label for="${id}">${f.label}</label
          ><select id="${id}">
            ${f.options.map(
              (o) =>
                html`<option value="${o}" ${String(o) === String(v) ? "selected" : ""}>
                  ${o}
                </option>`,
            )}
          </select>`,
        { hint: f.hint },
      ),
      bind: (r) => {
        el = $("select", r);
      },
      get: () => (f.type === "number" ? Number(el.value) : el.value),
    };
  },
  longtext(f, v) {
    const id = nextId();
    let el;
    const s = String(v ?? ""),
      rows = Math.min(14, Math.max(4, s.split("\n").length + 1));
    return {
      markup: shell(
        f,
        html`<label for="${id}">${f.label}</label
          ><textarea
            id="${id}"
            rows="${rows}"
            spellcheck="false"
            ${/\n|[{};]/.test(s) ? raw('class="mono"') : ""}
          >
${s}</textarea
          >`,
        { hint: f.hint },
      ),
      bind: (r) => {
        el = $("textarea", r);
      },
      get: () => el.value,
    };
  },
};

function lists(kind) {
  return (f, v) => {
    const id = nextId(),
      arr = Array.isArray(v) ? v : [];
    let el, count;
    const text = kind === "numbers" ? arr.join(", ") : arr.join("\n");
    const hint =
      kind === "numbers" ? "Separate values with commas or new lines." : "One item per line.";
    const parse = () =>
      kind === "numbers"
        ? el.value.split(/[\s,;]+/).filter(Boolean)
        : el.value
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean);
    return {
      markup: shell(
        f,
        html`<label for="${id}">${f.label}</label
          ><textarea
            id="${id}"
            class="mono"
            rows="${kind === "numbers" ? 3 : Math.min(10, Math.max(3, arr.length + 1))}"
            spellcheck="false"
            aria-describedby="${id}h"
          >
${text}</textarea
          >
          <p class="hint" id="${id}h">${hint} <span data-count></span></p>`,
      ),
      bind: (r) => {
        el = $("textarea", r);
        count = $("[data-count]", r);
        const upd = () => {
          const n = parse().length;
          count.textContent = `${n.toLocaleString()} ${kind === "numbers" ? (n === 1 ? "value" : "values") : n === 1 ? "item" : "items"}.`;
        };
        el.addEventListener("input", upd);
        upd();
      },
      get: () =>
        kind === "numbers"
          ? parse().map((t) => {
              const n = Number(t);
              if (!Number.isFinite(n)) throw new Error(`“${t}” is not a number.`);
              return n;
            })
          : parse(),
    };
  };
}

function cellInput(type, value, label) {
  if (type === "number")
    return html`<input
      type="number"
      step="any"
      inputmode="decimal"
      value="${value ?? ""}"
      aria-label="${label}"
    />`;
  if (type === "boolean")
    return html`<select aria-label="${label}">
      <option value="true" ${value === true ? "selected" : ""}>Yes</option>
      <option value="false" ${value === false ? "selected" : ""}>No</option>
    </select>`;
  return html`<input
    type="text"
    value="${value ?? ""}"
    aria-label="${label}"
    autocomplete="off"
    spellcheck="false"
  />`;
}
const readCell = (td, type) => {
  const c = $("input,select", td);
  return c.value;
};
const parseDelimited = (text) => {
  const lines = String(text)
    .replace(/\r/g, "")
    .split("\n")
    .filter((l) => l.trim() !== "");
  const d = lines.some((l) => l.includes("\t")) ? "\t" : ",";
  return lines.map((l) => l.split(d).map((c) => c.trim().replace(/^"|"$/g, "")));
};

function records(f, v) {
  const rows0 = Array.isArray(v) ? v : [],
    keys = f.columns ? f.columns.map((c) => c.key) : [...new Set(rows0.flatMap(Object.keys))];
  const cols = keys.map((k) => ({
    key: k,
    type: f.columns?.find((c) => c.key === k)?.type || typeOf(rows0.map((r) => r[k])),
    label: humanize(k),
    open: rows0.some((r) => r[k] === null),
  })); // open: a blank means “no limit”, which is null
  let root, body;
  let rows = rows0.map((r) => cols.map((c) => r[c.key]));
  const rowHtml = (vals, i) =>
    html`<tr>
      ${cols.map(
        (c, j) => html`<td>${cellInput(c.type, vals[j], `${c.label}, row ${i + 1}`)}</td>`,
      )}
      <td class="rm">
        <button type="button" class="btn btn-quiet" data-rm="${i}" aria-label="Remove row ${i + 1}">
          Remove
        </button>
      </td>
    </tr>`;
  const read = () => {
    rows = $$("tr", body)
      .filter((tr) => !$(".table-empty", tr))
      .map((tr) =>
        $$("td", tr)
          .slice(0, cols.length)
          .map((td, j) => readCell(td, cols[j].type)),
      );
  };
  const draw = () => {
    body.innerHTML = String(html`${rows.map(rowHtml)}`);
    if (!rows.length)
      body.innerHTML = String(
        html`<tr>
          <td colspan="${cols.length + 1}" class="table-empty">No rows yet. Add one below.</td>
        </tr>`,
      );
  };
  return {
    markup: shell(
      f,
      html`<div class="table-wrap editor-table">
          <table>
            <caption class="sr-only">
              ${f.label}
            </caption>
            <thead>
              <tr>
                ${cols.map((c) => html`<th scope="col">${c.label}</th>`)}
                <th scope="col"><span class="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody data-rows>
              ${rows.map(rowHtml)}
            </tbody>
          </table>
        </div>
        <div class="actions">
          <button type="button" class="btn" data-add>Add row</button
          ><button type="button" class="btn btn-quiet" data-paste-toggle aria-expanded="false">
            Paste from a spreadsheet
          </button>
        </div>
        <div class="paste" hidden>
          <label
            >Paste rows (from a spreadsheet or CSV)<textarea
              class="mono"
              rows="5"
              data-paste
            ></textarea>
          </label>
          <p class="hint">
            Use one line per row, with a column for each heading in the same order. A heading line
            is fine.
          </p>
          <button type="button" class="btn" data-replace>Replace the rows above</button>
          <p class="field-error" data-paste-error role="alert" hidden></p>
        </div>`,
      { legend: true, hint: f.hint },
    ),
    bind(r) {
      root = r;
      body = $("[data-rows]", r);
      r.addEventListener("click", (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-add")) {
          read();
          rows.push(cols.map((c) => (c.type === "boolean" ? false : "")));
          draw();
          $$("tr:last-child input, tr:last-child select", body)[0]?.focus();
        } else if (t.dataset.rm !== undefined) {
          read();
          rows.splice(Number(t.dataset.rm), 1);
          draw();
          $("[data-add]", r).focus();
        } else if (t.hasAttribute("data-paste-toggle")) {
          const p = $(".paste", r);
          p.hidden = !p.hidden;
          t.setAttribute("aria-expanded", String(!p.hidden));
          if (!p.hidden) $("[data-paste]", r).focus();
        } else if (t.hasAttribute("data-replace")) {
          const err = $("[data-paste-error]", r);
          err.hidden = true;
          const lines = parseDelimited($("[data-paste]", r).value);
          if (!lines.length) {
            err.textContent = "Paste at least one line first.";
            err.hidden = false;
            return;
          }
          const head = lines[0].map((h) => h.toLowerCase()),
            hasHead = cols.some(
              (c) => head.includes(c.key.toLowerCase()) || head.includes(c.label.toLowerCase()),
            );
          const idx = hasHead
            ? cols.map((c) => {
                const i = head.indexOf(c.key.toLowerCase());
                return i >= 0 ? i : head.indexOf(c.label.toLowerCase());
              })
            : cols.map((_, j) => j);
          rows = lines.slice(hasHead ? 1 : 0).map((l) =>
            cols.map((c, j) => {
              const x = l[idx[j]] ?? "";
              return c.type === "boolean" ? /^(true|yes|1)$/i.test(x) : x;
            }),
          );
          draw();
          $(".paste", r).hidden = true;
          $("[data-paste-toggle]", r).setAttribute("aria-expanded", "false");
        }
      });
    },
    get() {
      read();
      return rows.map((vals, i) => {
        const o = {};
        cols.forEach((c, j) => {
          const x = vals[j];
          if (c.type === "number") {
            if (String(x).trim() === "") {
              if (c.open) o[c.key] = null;
              return;
            }
            o[c.key] = num(x, `${c.label} in row ${i + 1}`);
          } else if (c.type === "boolean") o[c.key] = x === true || x === "true";
          else o[c.key] = c.type === "mixed" ? loose(x) : x;
        });
        return o;
      });
    },
  };
}

function keyvalue(f, v) {
  const entries0 = Object.entries(v && typeof v === "object" ? v : {});
  let body;
  let rows = entries0.map(([k, x]) => ({
    k,
    x,
    n: x === null,
    t: typeof x === "number" ? "number" : typeof x === "boolean" ? "boolean" : "string",
  }));
  const dom = typeOf(entries0.map(([, x]) => x));
  const rowHtml = (r, i) =>
    html`<tr>
      <th scope="row">
        <input
          type="text"
          value="${r.k}"
          aria-label="Name, item ${i + 1}"
          autocomplete="off"
          spellcheck="false"
          data-k
        />
      </th>
      <td data-t="${r.t}">${cellInput(r.t, r.x, `Value, item ${i + 1}`)}</td>
      <td class="rm">
        <button
          type="button"
          class="btn btn-quiet"
          data-rm="${i}"
          aria-label="Remove item ${i + 1}"
        >
          Remove
        </button>
      </td>
    </tr>`;
  const read = () => {
    const was = rows.map((r) => r.n);
    rows = $$("tr", body).map((tr, i) => {
      const td = $("td[data-t]", tr);
      return { k: $("[data-k]", tr).value, x: readCell(td), t: td.dataset.t, n: !!was[i] };
    });
  };
  const draw = () => {
    body.innerHTML = String(html`${rows.map(rowHtml)}`);
  };
  return {
    markup: shell(
      f,
      html`<div class="table-wrap editor-table">
          <table>
            <caption class="sr-only">
              ${f.label}
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Value</th>
                <th scope="col"><span class="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody data-rows>
              ${rows.map(rowHtml)}
            </tbody>
          </table>
        </div>
        <div class="actions"><button type="button" class="btn" data-add>Add item</button></div>`,
      { legend: true, hint: f.hint },
    ),
    bind(r) {
      body = $("[data-rows]", r);
      r.addEventListener("click", (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-add")) {
          read();
          rows.push({
            k: `item ${rows.length + 1}`,
            x: dom === "number" ? 0 : dom === "boolean" ? false : "",
            t: dom,
          });
          draw();
          $$("[data-k]", body).at(-1)?.focus();
        } else if (t.dataset.rm !== undefined) {
          read();
          rows.splice(Number(t.dataset.rm), 1);
          draw();
          $("[data-add]", r).focus();
        }
      });
    },
    get() {
      read();
      const o = {};
      for (const r of rows) {
        const k = r.k.trim();
        if (!k) throw new Error("Every item needs a name.");
        if (k in o) throw new Error(`Two items are both called “${k}”.`);
        o[k] =
          r.t === "number"
            ? num(r.x, `The value for “${k}”`)
            : r.t === "boolean"
              ? r.x === "true"
              : r.n && r.x === ""
                ? null
                : r.x;
      }
      return o;
    },
  };
}

function matrix(f, v) {
  let rows = Array.isArray(v) ? v.map((r) => [...r]) : [],
    body;
  const n = rows[0]?.length || 0;
  const rowHtml = (r, i) =>
    html`<tr>
      <th scope="row">${i + 1}</th>
      ${r.map(
        (x, j) =>
          html`<td>
            <input
              type="number"
              step="any"
              inputmode="decimal"
              value="${x}"
              aria-label="Row ${i + 1}, column ${j + 1}"
            />
          </td>`,
      )}
      <td class="rm">
        <button type="button" class="btn btn-quiet" data-rm="${i}" aria-label="Remove row ${i + 1}">
          Remove
        </button>
      </td>
    </tr>`;
  const read = () => {
    rows = $$("tr", body).map((tr) => $$("input", tr).map((i) => i.value));
  };
  const draw = () => {
    body.innerHTML = String(html`${rows.map(rowHtml)}`);
  };
  return {
    markup: shell(
      f,
      html`<div class="table-wrap editor-table">
          <table>
            <caption class="sr-only">
              ${f.label}
            </caption>
            <thead>
              <tr>
                <th scope="col">Row</th>
                ${Array.from({ length: n }, (_, j) => html`<th scope="col">Column ${j + 1}</th>`)}
                <th scope="col"><span class="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody data-rows>
              ${rows.map(rowHtml)}
            </tbody>
          </table>
        </div>
        <div class="actions"><button type="button" class="btn" data-add>Add row</button></div>`,
      { legend: true, hint: f.hint },
    ),
    bind(r) {
      body = $("[data-rows]", r);
      r.addEventListener("click", (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-add")) {
          read();
          rows.push(Array(n).fill(0));
          draw();
        } else if (t.dataset.rm !== undefined) {
          read();
          rows.splice(Number(t.dataset.rm), 1);
          draw();
        }
      });
    },
    get() {
      read();
      return rows.map((r, i) => r.map((x, j) => num(x, `Row ${i + 1}, column ${j + 1}`)));
    },
  };
}

function structured(f, v) {
  const id = nextId();
  let el, status;
  const check = () => {
    try {
      JSON.parse(el.value);
      status.textContent = "Valid.";
      status.className = "hint ok";
      return true;
    } catch (e) {
      status.textContent = `Not valid yet: ${e.message}`;
      status.className = "hint bad";
      return false;
    }
  };
  return {
    markup: shell(
      f,
      html`<label for="${id}">${f.label}</label>
        <p class="hint">
          Structured data. Keep the brackets and quotes balanced; the check below tells you when it
          is valid.
        </p>
        <textarea id="${id}" class="mono code" rows="10" spellcheck="false">
${JSON.stringify(v ?? null, null, 2)}</textarea
        >
        <div class="actions">
          <button type="button" class="btn btn-quiet" data-format>Tidy layout</button
          ><span class="hint" data-status role="status"></span>
        </div>`,
    ),
    bind(r) {
      el = $("textarea", r);
      status = $("[data-status]", r);
      el.addEventListener("input", check);
      $("[data-format]", r).addEventListener("click", () => {
        if (check()) el.value = JSON.stringify(JSON.parse(el.value), null, 2);
      });
      check();
    },
    get() {
      try {
        return JSON.parse(el.value);
      } catch (e) {
        throw new Error(`${f.label} is not valid data yet: ${e.message}`);
      }
    },
  };
}

/* Nested data (records with lists inside, maps of lists, settings with groups): shown as a form, not as code. */
const blank = (x) =>
  typeof x === "number"
    ? 0
    : typeof x === "string"
      ? ""
      : typeof x === "boolean"
        ? false
        : x === null
          ? null
          : Array.isArray(x)
            ? []
            : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, blank(v)]));
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const sameShape = (vals) =>
  vals.every((x) => isObj(x))
    ? new Set(vals.map((x) => Object.keys(x).join("|"))).size === 1
    : vals.every(Array.isArray);
function tree(f, v) {
  let state = structuredClone(v),
    root,
    host,
    text;
  const P = (p) => JSON.stringify(p),
    getAt = (p) => p.reduce((o, k) => o[k], state);
  const setAt = (p, val) => {
    if (!p.length) state = val;
    else getAt(p.slice(0, -1))[p.at(-1)] = val;
  };
  // An empty list borrows the shape of the same list in a neighbouring item, so a new entry has the right fields.
  const templateFor = (path) => {
    if (path.length < 2) return undefined;
    const k = path.at(-1);
    let box;
    try {
      box = getAt(path.slice(0, -2));
    } catch {
      return undefined;
    }
    for (const sib of Object.values(box || {})) {
      const l = sib && sib[k];
      if (Array.isArray(l) && l.length) return blank(l[0]);
    }
    return undefined;
  };
  const itemLabel = (x, i) => {
    const tag = isObj(x)
      ? Object.entries(x).find(
          ([k, y]) => /^(id|name|title|label|unit|code)$/i.test(k) && typeof y !== "object",
        )?.[1]
      : null;
    return tag ? `Item ${i + 1}: ${tag}` : `Item ${i + 1}`;
  };
  const isMap = (o) => {
    const vals = Object.values(o);
    return (
      vals.length > 0 &&
      vals.every((x) => x && typeof x === "object") &&
      sameShape(vals) &&
      (vals.every(Array.isArray) || vals.length > 0)
    );
  };
  function leaf(val, path, label) {
    const id = nextId("n"),
      p = P(path),
      lab = label ? html`<label for="${id}">${label}</label>` : "";
    if (typeof val === "number")
      return html`<div class="tf">
        ${lab}<input
          id="${id}"
          type="number"
          step="any"
          inputmode="decimal"
          value="${val}"
          data-p="${p}"
          data-t="number"
          ${label ? "" : raw(' aria-label="Value"')}
        />
      </div>`;
    if (typeof val === "boolean")
      return html`<div class="tf">
        ${lab}<select id="${id}" data-p="${p}" data-t="boolean">
          <option value="true" ${val ? raw("selected") : ""}>Yes</option>
          <option value="false" ${!val ? raw("selected") : ""}>No</option>
        </select>
      </div>`;
    const long = typeof val === "string" && (val.length > 70 || val.includes("\n"));
    return long
      ? html`<div class="tf tf-wide">
          ${lab}<textarea id="${id}" rows="3" data-p="${p}" data-t="string">${val}</textarea>
        </div>`
      : html`<div class="tf">
          ${lab}<input
            id="${id}"
            type="text"
            value="${val ?? ""}"
            data-p="${p}"
            data-t="${val === null ? "nullable" : "string"}"
            autocomplete="off"
            spellcheck="false"
          />
        </div>`;
  }
  function list(a, path, label) {
    const id = nextId("n"),
      nums = typeof a[0] === "number";
    return html`<div class="tf tf-wide">
      <label for="${id}">${label || "Values"}</label
      ><textarea
        id="${id}"
        class="mono"
        rows="2"
        data-p="${P(path)}"
        data-t="${nums ? "list-number" : "list-string"}"
      >
${nums ? a.join(", ") : a.join("\n")}</textarea
      >
      <p class="hint">${nums ? "Separate values with commas." : "One item per line."}</p>
    </div>`;
  }
  function node(val, path, label) {
    if (Array.isArray(val)) {
      if (!val.length) {
        const tpl = templateFor(path);
        return html`<div class="tf tf-wide">
          <span class="tf-label">${label || "Items"}</span>
          <p class="hint">None yet.</p>
          ${tpl !== undefined
            ? html`<button
                type="button"
                class="btn"
                data-add="${P(path)}"
                data-tpl="${JSON.stringify(tpl)}"
              >
                Add item
              </button>`
            : ""}
        </div>`;
      }
      if (val.every((x) => typeof x === "number") || val.every((x) => typeof x === "string"))
        return list(val, path, label);
      return html`<fieldset class="tree-group">
        ${label ? html`<legend>${label}</legend>` : ""}${val.map(
          (x, i) =>
            html`<div class="tree-item">
              <div class="tree-item-head">
                <strong>${itemLabel(x, i)}</strong
                ><button type="button" class="btn btn-quiet" data-rm="${P([...path, i])}">
                  Remove
                </button>
              </div>
              ${node(x, [...path, i], null)}
            </div>`,
        )}<button type="button" class="btn" data-add="${P(path)}">Add item</button>
      </fieldset>`;
    }
    if (isObj(val)) {
      const es = Object.entries(val);
      if (isMap(val) && path.length >= 0 && es.every(([, x]) => typeof x === "object"))
        return html`<fieldset class="tree-group">
          ${label ? html`<legend>${label}</legend>` : ""}${es.map(
            ([k, x]) =>
              html`<div class="tree-item">
                <div class="tree-item-head">
                  <label
                    >Name
                    <input
                      type="text"
                      value="${k}"
                      data-rename="${P(path)}"
                      data-key="${k}"
                      autocomplete="off"
                      spellcheck="false" /></label
                  ><button type="button" class="btn btn-quiet" data-rm="${P([...path, k])}">
                    Remove
                  </button>
                </div>
                ${node(x, [...path, k], null)}
              </div>`,
          )}<button type="button" class="btn" data-addkey="${P(path)}">Add entry</button>
        </fieldset>`;
      const body = html`<div class="tree-fields">
        ${es.map(([k, x]) =>
          typeof x === "object" && x !== null
            ? html`<div class="tf-wide">${node(x, [...path, k], humanize(k))}</div>`
            : leaf(x, [...path, k], humanize(k)),
        )}
      </div>`;
      return label
        ? html`<fieldset class="tree-group">
            <legend>${label}</legend>
            ${body}
          </fieldset>`
        : body;
    }
    return leaf(val, path, label);
  }
  const draw = () => {
    host.innerHTML = String(node(state, [], null));
  };
  const flag = (el, bad) => {
    el.toggleAttribute("aria-invalid", bad);
    if (bad) el.setAttribute("aria-invalid", "true");
  };
  function onInput(e) {
    const el = e.target;
    if (!el.dataset?.p) return;
    const p = JSON.parse(el.dataset.p),
      t = el.dataset.t;
    if (t === "number") {
      const n = Number(el.value);
      const bad = el.value.trim() === "" || !Number.isFinite(n);
      flag(el, bad);
      if (!bad) setAt(p, n);
    } else if (t === "boolean") setAt(p, el.value === "true");
    else if (t === "nullable")
      setAt(
        p,
        el.value === ""
          ? null
          : /^-?\d+(\.\d+)?$/.test(el.value.trim())
            ? Number(el.value)
            : el.value,
      );
    else if (t === "list-number") {
      const toks = el.value.split(/[\s,;]+/).filter(Boolean),
        nums = toks.map(Number),
        bad = nums.some((n) => !Number.isFinite(n));
      flag(el, bad);
      if (!bad) setAt(p, nums);
    } else if (t === "list-string")
      setAt(
        p,
        el.value
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean),
      );
    else setAt(p, el.value);
  }
  return {
    markup: shell(
      f,
      html`<div data-tree></div>
        <div data-text hidden>
          <textarea
            class="mono code"
            rows="12"
            spellcheck="false"
            aria-label="${f.label} as text"
          ></textarea>
        </div>
        <div class="actions">
          <button type="button" class="btn btn-quiet" data-mode aria-pressed="false">
            Edit as text (advanced)</button
          ><span class="hint" data-status role="status"></span>
        </div>`,
      { legend: true, hint: f.hint },
    ),
    bind(r) {
      root = r;
      host = $("[data-tree]", r);
      text = $("[data-text] textarea", r);
      draw();
      r.addEventListener("input", onInput);
      r.addEventListener("change", (e) => {
        onInput(e);
        const el = e.target;
        if (el.dataset?.rename !== undefined) {
          const p = JSON.parse(el.dataset.rename),
            o = getAt(p),
            nk = el.value.trim(),
            ok = el.dataset.key;
          if (!nk || (nk !== ok && nk in o)) {
            el.value = ok;
            $("[data-status]", r).textContent = nk
              ? `There is already an entry called “${nk}”.`
              : "An entry needs a name.";
            return;
          }
          setAt(p, Object.fromEntries(Object.entries(o).map(([k, x]) => [k === ok ? nk : k, x])));
          draw();
        }
      });
      r.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        $("[data-status]", r).textContent = "";
        if (b.dataset.rm) {
          const p = JSON.parse(b.dataset.rm),
            par = getAt(p.slice(0, -1));
          if (Array.isArray(par)) par.splice(p.at(-1), 1);
          else delete par[p.at(-1)];
          draw();
        } else if (b.dataset.add) {
          const p = JSON.parse(b.dataset.add),
            a = getAt(p);
          a.push(b.dataset.tpl ? JSON.parse(b.dataset.tpl) : blank(a[a.length - 1]));
          draw();
          $$(".tree-item", host).at(-1)?.querySelector("input,select,textarea")?.focus();
        } else if (b.dataset.addkey) {
          const p = JSON.parse(b.dataset.addkey),
            o = getAt(p),
            last = Object.values(o).at(-1);
          let i = Object.keys(o).length + 1;
          while (`item ${i}` in o) i++;
          o[`item ${i}`] = blank(last);
          draw();
        } else if (b.hasAttribute("data-mode")) {
          const toText = text.parentElement.hidden;
          if (toText) {
            text.value = JSON.stringify(state, null, 2);
            host.hidden = true;
            text.parentElement.hidden = false;
            b.textContent = "Back to the form";
          } else {
            try {
              state = JSON.parse(text.value);
            } catch (er) {
              $("[data-status]", r).textContent = `Not valid yet: ${er.message}`;
              return;
            }
            draw();
            host.hidden = false;
            text.parentElement.hidden = true;
            b.textContent = "Edit as text (advanced)";
          }
          b.setAttribute("aria-pressed", String(toText));
        }
      });
    },
    get() {
      if (!text.parentElement.hidden) {
        try {
          return JSON.parse(text.value);
        } catch (e) {
          throw new Error(`${f.label} is not valid data yet: ${e.message}`);
        }
      }
      if ($('[aria-invalid="true"]', root))
        throw new Error("Some values are not valid numbers. They are marked above.");
      return structuredClone(state);
    },
  };
}

const EDITORS = {
  ...simple,
  numbers: lists("numbers"),
  strings: lists("strings"),
  records,
  keyvalue,
  matrix,
  tree,
  structured,
};

/** Builds a form for an exercise's fields. `initial` holds the starting values (the example, or the person's last inputs). */
export function createForm(fields, initial = {}) {
  const parts = fields
      .filter((f) => !f.hidden)
      .map((f) => ({
        f,
        ed: (EDITORS[f.kind] || EDITORS.text)(f, f.name in initial ? initial[f.name] : f.default),
      })),
    fixed = fields.filter((f) => f.hidden);
  const wrapper = (f, root) => $$("[data-field]", root).find((el) => el.dataset.field === f.name);
  return {
    markup: html`${parts.map((p) => p.ed.markup)}`,
    bind(root) {
      parts.forEach((p) => p.ed.bind(wrapper(p.f, root)));
      this.root = root;
    },
    /** Reads every input. Returns { values } or { errors: [{ name, message }] } and shows each message beside its input. */
    collect() {
      const values = Object.fromEntries(fixed.map((f) => [f.name, f.default])),
        errors = [];
      for (const { f, ed } of parts) {
        const w = wrapper(f, this.root),
          box = $(".field-error", w);
        box.hidden = true;
        box.textContent = "";
        try {
          values[f.name] = ed.get();
        } catch (e) {
          errors.push({ name: f.name, message: e.message });
          box.textContent = e.message;
          box.hidden = false;
        }
      }
      if (errors.length) {
        const first = wrapper(
          fields.find((x) => x.name === errors[0].name),
          this.root,
        );
        $("input,select,textarea", first)?.focus();
        return { errors };
      }
      return { values };
    },
  };
}
export { esc };
