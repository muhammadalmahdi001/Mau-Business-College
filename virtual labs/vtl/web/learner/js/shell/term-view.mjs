// One terminal on screen: xterm.js bound to a session's WebSocket.
// Handles loading the vendored libraries, themes, reconnecting with the server-side replay, pasting large text,
// resize, search, copy/paste keys, prompt markers (OSC 777) and file drops.
import { wsUrl } from "./client.mjs";

const VENDOR = new URL("../../vendor/xterm/", import.meta.url).href;
let loading = null;

function addScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(s);
  });
}

export function loadXterm() {
  if (loading) return loading;
  loading = (async () => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${VENDOR}xterm.css`;
    document.head.append(css);
    await addScript(`${VENDOR}xterm.js`);
    await Promise.all(
      ["fit", "web-links", "search", "unicode11", "clipboard"].map((n) =>
        addScript(`${VENDOR}addon-${n}.js`),
      ),
    );
    const pick = (g, name) => window[g]?.[name] || window[g];
    return {
      Terminal: pick("Terminal", "Terminal"),
      FitAddon: pick("FitAddon", "FitAddon"),
      WebLinksAddon: pick("WebLinksAddon", "WebLinksAddon"),
      SearchAddon: pick("SearchAddon", "SearchAddon"),
      Unicode11Addon: pick("Unicode11Addon", "Unicode11Addon"),
      ClipboardAddon: pick("ClipboardAddon", "ClipboardAddon"),
    };
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export const THEMES = {
  midnight: {
    name: "Midnight",
    background: "#0d1117",
    foreground: "#d6deeb",
    cursor: "#7fdbca",
    selectionBackground: "#264f78",
    black: "#1b2230",
    red: "#ff6b6b",
    green: "#7ee787",
    yellow: "#e3b341",
    blue: "#79c0ff",
    magenta: "#d2a8ff",
    cyan: "#56d4dd",
    white: "#c9d1d9",
    brightBlack: "#6e7681",
    brightRed: "#ffa198",
    brightGreen: "#aff5b4",
    brightYellow: "#f2cc60",
    brightBlue: "#a5d6ff",
    brightMagenta: "#e2c5ff",
    brightCyan: "#8be9fd",
    brightWhite: "#f0f6fc",
  },
  paper: {
    name: "Paper",
    background: "#fbfaf7",
    foreground: "#2b2f36",
    cursor: "#0b6e99",
    selectionBackground: "#cfe3f3",
    black: "#2b2f36",
    red: "#c0392b",
    green: "#1e7b34",
    yellow: "#8a6d00",
    blue: "#1f5fbf",
    magenta: "#8250c4",
    cyan: "#0b7285",
    white: "#6b7280",
    brightBlack: "#6b7280",
    brightRed: "#d9534f",
    brightGreen: "#2e9b46",
    brightYellow: "#a07f00",
    brightBlue: "#2f73d9",
    brightMagenta: "#9a66dd",
    brightCyan: "#1491a8",
    brightWhite: "#111827",
  },
  solar: {
    name: "Solar dark",
    background: "#002b36",
    foreground: "#93a1a1",
    cursor: "#b58900",
    selectionBackground: "#073642",
    black: "#073642",
    red: "#dc322f",
    green: "#859900",
    yellow: "#b58900",
    blue: "#268bd2",
    magenta: "#d33682",
    cyan: "#2aa198",
    white: "#eee8d5",
    brightBlack: "#586e75",
    brightRed: "#cb4b16",
    brightGreen: "#586e75",
    brightYellow: "#657b83",
    brightBlue: "#839496",
    brightMagenta: "#6c71c4",
    brightCyan: "#93a1a1",
    brightWhite: "#fdf6e3",
  },
  contrast: {
    name: "High contrast",
    background: "#000000",
    foreground: "#ffffff",
    cursor: "#ffff00",
    selectionBackground: "#1a5fb4",
    black: "#000000",
    red: "#ff5555",
    green: "#55ff55",
    yellow: "#ffff55",
    blue: "#6c9fff",
    magenta: "#ff77ff",
    cyan: "#55ffff",
    white: "#ffffff",
    brightBlack: "#a0a0a0",
    brightRed: "#ff8888",
    brightGreen: "#88ff88",
    brightYellow: "#ffff88",
    brightBlue: "#99bbff",
    brightMagenta: "#ffaaff",
    brightCyan: "#88ffff",
    brightWhite: "#ffffff",
  },
};

export const DEFAULT_PREFS = {
  theme: "midnight",
  fontSize: 14,
  fontFamily: '"JetBrains Mono", "Fira Code", Menlo, Consolas, "DejaVu Sans Mono", monospace',
  cursorBlink: true,
  scrollback: 5000,
  bell: false,
};

const BACKOFF = [500, 1000, 2000, 4000, 8000, 15000];
const PASTE_CHUNK = 6000;

export class TermView {
  constructor({ host, sessionId, mode = "rw", prefs = DEFAULT_PREFS, handlers = {} }) {
    this.host = host;
    this.id = sessionId;
    this.mode = mode;
    this.prefs = { ...DEFAULT_PREFS, ...prefs };
    this.h = handlers;
    this.state = "connecting";
    this.attempt = 0;
    this.ws = null;
    this.term = null;
    this.disposed = false;
    this.ended = false;
    this.cwd = null;
    this.lastExit = null;
    this.fg = null;
    this.peers = [];
    this.pendingResize = null;
    this.pingTimer = null;
    this.latency = null;
    this.stats = { bytesIn: 0, reconnects: 0 };
  }

  async mount() {
    const x = await loadXterm();
    if (this.disposed) return this;
    const t = new x.Terminal({
      fontFamily: this.prefs.fontFamily,
      fontSize: this.prefs.fontSize,
      cursorBlink: this.prefs.cursorBlink,
      scrollback: this.prefs.scrollback,
      theme: THEMES[this.prefs.theme] || THEMES.midnight,
      allowProposedApi: true,
      convertEol: false,
      macOptionIsMeta: true,
      rightClickSelectsWord: true,
      disableStdin: this.mode === "watch",
      altClickMovesCursor: true,
      screenReaderMode: false,
    });
    this.term = t;
    this.fit = new x.FitAddon();
    this.search = new x.SearchAddon();
    t.loadAddon(this.fit);
    t.loadAddon(this.search);
    t.loadAddon(
      new x.WebLinksAddon((e, uri) => {
        if (e.ctrlKey || e.metaKey || true) window.open(uri, "_blank", "noopener,noreferrer");
      }),
    );
    try {
      const u = new x.Unicode11Addon();
      t.loadAddon(u);
      t.unicode.activeVersion = "11";
    } catch {
      /* optional */
    }
    try {
      t.loadAddon(new x.ClipboardAddon());
    } catch {
      /* optional */
    }
    t.open(this.host);
    this.#bindKeys();
    this.#bindOsc();
    t.onData((d) => this.send(d));
    t.onBinary((d) => this.send(d));
    t.onBell(() => {
      if (this.prefs.bell) this.h.onBell?.();
    });
    t.onTitleChange((title) => this.h.onTitle?.(title));
    this.ro = new ResizeObserver(() => this.refit());
    this.ro.observe(this.host);
    this.#bindDrop();
    this.refit(true);
    this.connect();
    return this;
  }

  #bindKeys() {
    this.term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.code === "KeyC") {
        this.copy();
        return false;
      }
      if (e.ctrlKey && !e.shiftKey && e.code === "KeyC" && this.term.hasSelection()) {
        this.copy();
        this.term.clearSelection();
        return false;
      }
      if (mod && e.shiftKey && e.code === "KeyV") {
        navigator.clipboard
          ?.readText()
          .then((t) => this.paste(t))
          .catch(() => {});
        return false;
      }
      if (mod && !e.shiftKey && e.code === "KeyF") {
        this.h.onSearch?.();
        return false;
      }
      if (mod && (e.code === "Equal" || e.code === "NumpadAdd")) {
        this.setFont(this.prefs.fontSize + 1);
        return false;
      }
      if (mod && (e.code === "Minus" || e.code === "NumpadSubtract")) {
        this.setFont(this.prefs.fontSize - 1);
        return false;
      }
      if (mod && e.code === "Digit0") {
        this.setFont(DEFAULT_PREFS.fontSize);
        return false;
      }
      if (e.ctrlKey && e.shiftKey && e.code === "KeyL") {
        this.term.clear();
        return false;
      }
      return true;
    });
  }

  // OSC 777;vtl;exit=0;cwd=/mnt/x   and   OSC 777;vtl;open=<path> (from `vtl edit <file>`)
  #bindOsc() {
    this.term.parser.registerOscHandler(777, (data) => {
      if (!data.startsWith("vtl;")) return false;
      const kv = {};
      for (const part of data.slice(4).split(";")) {
        const i = part.indexOf("=");
        if (i > 0) kv[part.slice(0, i)] = part.slice(i + 1);
      }
      if (kv.cwd !== undefined) this.cwd = kv.cwd;
      if (kv.exit !== undefined) {
        this.lastExit = Number(kv.exit);
        this.h.onPrompt?.({ exit: this.lastExit, cwd: this.cwd });
      }
      if (kv.open && !this.replaying) this.h.onOpenFile?.(kv.open);
      if (kv.preview && !this.replaying) this.h.onPreview?.(Number(kv.preview));
      return true;
    });
  }

  #bindDrop() {
    const el = this.host;
    el.addEventListener("dragover", (e) => {
      if (this.mode === "watch") return;
      e.preventDefault();
      el.classList.add("drop");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drop");
      if (this.mode === "watch" || !e.dataTransfer?.files?.length) return;
      this.h.onDropFiles?.([...e.dataTransfer.files], this.cwd);
    });
  }

  refit(force = false) {
    if (!this.term || !this.host.isConnected || !this.host.clientWidth) return;
    try {
      this.fit.fit();
    } catch {
      return;
    }
    const { cols, rows } = this.term;
    if (
      !force &&
      this.pendingResize &&
      this.pendingResize.cols === cols &&
      this.pendingResize.rows === rows
    )
      return;
    this.pendingResize = { cols, rows };
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      if (this.mode !== "watch") this.#raw({ t: "resize", cols, rows });
    }, 120);
  }

  setFont(px) {
    this.prefs.fontSize = Math.max(9, Math.min(28, px));
    this.term.options.fontSize = this.prefs.fontSize;
    this.refit();
    this.h.onPrefs?.(this.prefs);
  }

  setTheme(name) {
    this.prefs.theme = THEMES[name] ? name : "midnight";
    this.term.options.theme = THEMES[this.prefs.theme];
    this.h.onPrefs?.(this.prefs);
  }

  #setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.h.onState?.(s);
  }

  connect() {
    if (this.disposed || this.ended) return;
    this.#setState(this.attempt ? "reconnecting" : "connecting");
    let ws;
    try {
      ws = new WebSocket(wsUrl(this.id, { mode: this.mode === "watch" ? "watch" : this.mode }));
    } catch {
      this.#retry();
      return;
    }
    this.ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
    };
    ws.onmessage = (ev) => this.#onMessage(ev.data);
    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      if (this.disposed || this.ended) return;
      if (ev.code === 1000 && ev.reason === "terminal closed") {
        this.#end({ gone: true });
        return;
      }
      if (!opened && this.attempt >= 2) {
        // never connected: the session is probably gone (closed elsewhere, expired, or refused)
        this.#end({ gone: true });
        return;
      }
      this.#retry(ev.code);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  #retry() {
    if (this.disposed || this.ended) return;
    this.#setState("reconnecting");
    const wait = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)];
    this.attempt++;
    this.stats.reconnects++;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), wait);
  }

  #end(info) {
    this.ended = true;
    this.#setState("ended");
    this.h.onExit?.(info);
  }

  #onMessage(raw) {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    switch (m.t) {
      case "ready":
        this.attempt = 0;
        this.mode = m.mode || this.mode;
        this.term.options.disableStdin = this.mode === "watch";
        this.term.reset();
        // Replayed history must not trigger actions (open file, open preview) that already happened.
        if (m.replay) {
          this.replaying = true;
          this.term.write(m.replay, () => {
            this.replaying = false;
          });
        }
        this.cwd = m.cwd || this.cwd;
        this.owner = m.owner;
        this.#setState(m.state === "exited" ? "ended" : "live");
        if (m.state === "exited") {
          this.ended = true;
          this.h.onExit?.(m.exit || {});
        }
        this.h.onReady?.(m);
        this.pendingResize = null;
        this.refit(true);
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.#raw({ t: "ping", at: Date.now() }), 15000);
        break;
      case "out":
        this.stats.bytesIn += m.d.length;
        this.term.write(m.d);
        this.h.onActivity?.();
        break;
      case "exit":
        this.term.write(
          `\r\n\x1b[2m[process ended${m.code !== null && m.code !== undefined ? ` with code ${m.code}` : ""}${m.reason ? `: ${m.reason}` : ""}]\x1b[0m\r\n`,
        );
        this.#end(m);
        break;
      case "fg":
        this.fg = m;
        this.h.onForeground?.(m);
        break;
      case "peers":
        this.peers = m.list || [];
        this.h.onPeers?.(this.peers, m.assist);
        break;
      case "warn":
        this.term.write(`\r\n\x1b[33m[${m.msg}]\x1b[0m\r\n`);
        this.h.onWarn?.(m.msg);
        break;
      case "size":
        break;
      case "pong":
        this.latency = m.at ? Date.now() - m.at : null;
        this.h.onLatency?.(this.latency);
        break;
      default:
        break;
    }
  }

  #raw(obj) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  send(d) {
    if (this.mode === "watch" || !d) return;
    if (this.ended) return;
    this.#raw({ t: "in", d });
  }

  async paste(text) {
    if (this.mode === "watch" || !text) return;
    const bracketed = this.term.modes?.bracketedPasteMode;
    const body = text.replace(/\r?\n/g, "\r");
    const data = bracketed ? `\x1b[200~${body}\x1b[201~` : body;
    for (let i = 0; i < data.length; i += PASTE_CHUNK) {
      this.send(data.slice(i, i + PASTE_CHUNK));
      if (data.length > PASTE_CHUNK) await new Promise((r) => setTimeout(r, 30));
    }
  }

  copy() {
    const s = this.term.getSelection();
    if (s) navigator.clipboard?.writeText(s).catch(() => {});
    return s;
  }

  interrupt() {
    this.#raw({ t: "signal", sig: "INT" });
  }
  setAssist(on) {
    this.#raw({ t: "assist", on: !!on });
  }
  focus() {
    this.term?.focus();
  }
  clear() {
    this.term?.clear();
  }
  findNext(q, opts) {
    return this.search?.findNext(q, { caseSensitive: false, ...opts });
  }
  findPrev(q, opts) {
    return this.search?.findPrevious(q, { caseSensitive: false, ...opts });
  }
  clearSearch() {
    this.search?.clearDecorations?.();
  }
  type(text) {
    this.send(text);
  }
  text() {
    const b = this.term.buffer.active;
    const out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) ?? "");
    return out.join("\n").replace(/\n+$/, "");
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.resizeTimer);
    this.ro?.disconnect();
    try {
      this.ws?.close();
    } catch {
      /* closed */
    }
    try {
      this.term?.dispose();
    } catch {
      /* disposed */
    }
  }
}
