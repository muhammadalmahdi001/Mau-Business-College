# VTL Terminal

A real shell for every learner, in the browser: their own files, Python and Node, package installs (`npm`, `pip`), scientific
libraries (`numpy`, `scipy`, `scikit-learn`, ...), small neural networks on CPU, and a code editor beside it. It is a separate
microservice (`vtl/microservices/terminal`), reached through the VTL core so the browser only talks to one origin.

```
Browser (learner UI: xterm.js, explorer, editor, packages panel)
   │  HTTPS /api/v1/terminal/*   WSS /ws/terminal/:id
   ▼
VTL core (core/lib/proxy.mjs: forwards, adds nothing)
   ▼
Terminal service  :4200        Egress proxy  :4201 (package registries only)
   ├─ sessions: PTY via pty/ptyhelper.py, scrollback replay, trainer watch/assist
   ├─ sandbox:  user+mount+pid+ipc+uts namespaces, resource limits, watchdog
   ├─ files / packages / templates / audit log
   └─ workspaces/<user>/  (projects, .venv, node_modules, caches)
```

## Run it

```bash
# 1. terminal service (needs node >= 20, python3 with venv, util-linux: unshare, prlimit, setpriv)
cd vtl && VTL_SECRET=<same as core> node microservices/terminal/server.mjs
# 2. VTL core, pointing at it (default is http://127.0.0.1:4200; "off" disables the proxy)
VTL_SECRET=<same> VTL_TERMINAL_URL=http://127.0.0.1:4200 node core/server.mjs
# 3. open the learner UI -> Terminal
```

Docker: `microservices/terminal/docker/` (Dockerfile + compose). Not built in the environment this was written in; read the
notes on seccomp below before using it.

## What a learner gets

* Several terminals in tabs, kept on the server: reload the page, close the laptop, reconnect and the shell is still there with
  its recent output replayed. Profiles: bash, Python REPL, Node REPL.
* `npm install <pkg>` and `pip install <pkg>` work. Python packages go into a private venv (`~/.venv`) that is already active.
  `vtl env list` / `vtl env install ml` install ready-made sets (data science, ML, NLP, PyTorch CPU, Flask, Express, ...).
* Files: explorer (drag and drop, upload, download, search), editor with save conflict detection, starter templates.
* Packages panel: installed lists, name look-up on the registry before installing, live install log, cancel.
* Usage panel: disk, memory, downloads, limits. Trainers also get a Learners panel (watch, request help, read history).
* `vtl` command inside the shell: `vtl help | whoami | ls | info | run | env | doctor | quota | new | init | serve | preview | ports | templates | edit`.
  `vtl edit file.py` opens the file in the browser editor next to the terminal.
* **Whole projects, with Git.** `git` works from the first minute (name, e-mail, `main` as first branch are preset; GitHub is reachable
  for clone, push and pull). `vtl init myapp --node|--python|--web` makes a repository with README, `.gitignore`, a starter and a first
  commit. `vtl new` lists starter projects: static website, Flask app, Express website + API, empty Git project, plus the
  earlier Node/SciPy/ML ones. The Templates panel does the same from the browser, and templates marked `"git": true` start as repositories.
* **Run it and see it in the browser (Preview).** Start any web app (`npm start`, `python app.py`, `flask run`, `vtl serve`, ...). The
  **Preview** button above the terminal (and a notice) shows the app in a panel beside the terminal, with a port picker, a path bar,
  reload and open-in-new-tab. A freshly started server appears by itself; `vtl preview <port>` opens it on demand.
* **Your own port.** The machine is shared, so every learner has a private port in `$PORT` (`TERM_PORT_BASE` + a stable number).
  Templates and `vtl serve` use it. If a program fails with "address already in use", the terminal explains and shows the learner's port.

## Security model (read this)

| Layer | What it does | What it does NOT do |
|---|---|---|
| Namespaces (`unshare`) | Private `/tmp`, private process list, workspace mounted as home, other workspaces and the service data directory hidden, system read-only | No network namespace: a shell can open sockets to anything the container can reach |
| Egress proxy | Package managers go through it: allow-listed hosts only, ports 80/443, no private/loopback addresses, per-user byte quota, denials logged | Cannot stop a program that ignores proxy settings and opens raw sockets |
| Limits | CPU seconds, file size, open files, processes (`prlimit`); memory per terminal (watchdog kills the tree); disk quota with soft/hard limits; session count; idle/detached/lifetime timeouts | Memory is enforced by polling every few seconds, not by a cgroup |
| Identity | Same signed tokens as the core; learners cannot see or attach to each other's terminals | |
| Audit | Hash-chained log of session start/stop, installs, file writes, trainer watch/assist, kills. Keystrokes are never logged | |

* Inside the sandbox the learner appears as `root` of their own private namespace. That is not root on the host: host files are
  read-only for them. When the service itself runs as root it drops to a per-learner uid first (`setpriv`).
* If user namespaces are unavailable the service falls back to the **weak** profile (environment scrubbing and limits only). It
  refuses to start in production in that state unless `TERM_ALLOW_UNSAFE=1`. The UI shows "Weak sandbox".
* **Network policy** (required in production): allow outbound traffic from the terminal container only to the package
  registries (and the lab API), using your firewall, Kubernetes NetworkPolicy, or cloud security groups. Learners' dev servers
  bind to the host loopback (no network namespace), so two learners can collide on a port and can reach each other's servers.
* Docker: the default seccomp profile blocks creating user namespaces. Use a custom profile that allows it, or relax seccomp for
  this one container on a host you control. A stronger isolation boundary (one container or microVM per learner, gVisor, Kata)
  is the right next step for hostile environments; this service is written so that only `sandbox.mjs` and `runner.mjs` change.
* TLS-inspecting networks: Node ignores the system certificate store. If `npm` fails with `SELF_SIGNED_CERT_IN_CHAIN`, set
  `TERM_CA_BUNDLE` (or `NODE_EXTRA_CA_CERTS`) to your CA bundle; it is passed to npm, pip, curl and git in every shell.

## Configuration (environment)

| Variable | Default | Meaning |
|---|---|---|
| `VTL_SECRET` | dev value | Token signing secret, **must match the core** (production refuses the default) |
| `TERM_PORT` / `TERM_HOST` | 4200 / 127.0.0.1 | Listen address. `TERM_PROXY_PORT` (4201) is the egress proxy (loopback only) |
| `TERM_DATA` | `./terminal-data` | Workspaces, audit log, uid map |
| `TERM_SANDBOX` | auto | `auto`, `userns`, `none` |
| `TERM_MAX_SESSIONS` | 4 | Terminals per learner (trainers x1.5, admins x2) |
| `TERM_DISK_QUOTA_MB` | 2048 | Per learner (hard stop at x1.25) |
| `TERM_MEM_LIMIT_MB` | 2048 | Per terminal, whole process tree |
| `TERM_IDLE_KILL_MIN` / `TERM_DETACHED_KILL_MIN` / `TERM_MAX_LIFETIME_MIN` | 60 / 30 / 480 | Cleanup timers |
| `TERM_EGRESS` | proxy | `proxy`, `open`, `none` |
| `TERM_ALLOWED_HOSTS`, `TERM_EXTRA_ALLOWED_HOSTS` | npm, PyPI, GitHub, PyTorch, Hugging Face, ... | Egress allow-list (`*.example.org` wildcards) |
| `TERM_EGRESS_MB` | 4096 | Download quota per learner |
| `TERM_CA_BUNDLE` | none | CA bundle passed to learner tools (a copy is placed in each workspace so the sandbox can always read it) |
| `TERM_PREVIEW` | on | `off` disables the browser preview |
| `TERM_PREVIEW_PORT` / `TERM_PREVIEW_HOST` | 4202 / same as `TERM_HOST` | The preview listener: its own origin, see "Browser preview" |
| `TERM_PREVIEW_URL` | none | Public address of the preview listener when it sits behind a reverse proxy (e.g. `https://preview.example.org`) |
| `TERM_PORT_BASE` / `TERM_PORT_SPAN` | 4300 / 2000 | Range of the per-learner `$PORT` values |
| core: `VTL_PREVIEW_PORT`, `VTL_PREVIEW_FRAME_SRC` | 4202, none | Let the lab page frame the preview origin (Content-Security-Policy `frame-src`) |
| `TERM_VTL_API` | `http://127.0.0.1:4100/api/v1` | Where the `vtl` command finds the lab API |
| `TERM_SERVICE_KEY` | none | Lets another service call this one (`X-VTL-Service-Key`) |

## API (all under `/api/v1/terminal`, Bearer token)

Sessions: `GET/POST /sessions`, `GET/PATCH/DELETE /sessions/:id`, `POST /sessions/:id/signal`, `GET /sessions/:id/scrollback`.
Files: `GET /files`, `GET/PUT /files/content`, `POST /files/mkdir|move|exec|upload`, `DELETE /files`, `GET /files/search|download`.
Packages: `GET /packages/environments|pip|npm|check|search`, `GET/POST /packages/jobs`, `GET/DELETE /packages/jobs/:id`,
`GET /packages/jobs/:id/stream` (SSE). Workspace: `GET /workspace/templates|usage`, `POST /workspace/templates/:id|reset`.
Preview: `GET /ports` (the learner's own listening ports), `POST /preview {port,path}` (returns the address path with a signed preview key), `POST /workspace/git-init {path}`.
Other: `GET /me`, `GET /runtimes`, `GET /health` (public). Staff: `GET /admin/sessions|audit|egress|overview`, `POST /admin/sessions/:id/kill`.

WebSocket `/ws/terminal/:id?token=...&mode=rw|watch|assist`. Client to server (JSON): `{t:"in",d}`, `{t:"resize",cols,rows}`,
`{t:"signal",sig}`, `{t:"assist",on}`, `{t:"ping",at}`. Server to client: `ready` (with `replay`), `out`, `exit`, `fg`, `peers`, `warn`, `pong`.
Prompt markers use the private escape `ESC ] 777 ; vtl ; exit=N;cwd=PATH BEL`, which also carries `open=FILE` from `vtl edit`.

## Browser preview (how it works, and why it is built this way)

A learner's web page is arbitrary code. If it were served from the lab's own address, opening a classmate's preview link would run
their JavaScript with access to *your* lab sign-in. So previews are served from a **separate origin**, a separate listener
(`TERM_PREVIEW_PORT`, default 4202; the browser treats another port as another origin and keeps it away from the lab's storage).

* The panel asks `POST /preview` for a link `http://<lab host>:4202/<preview key>/<port>/`. The key is signed (scope `preview`, 8 h,
  names one learner) and is useless as an API token; the lab's own token is refused there.
* A port is served only when a process in **that learner's own terminals** is listening on it (read from `/proc`, see `ports.mjs`).
  Other services on the machine and other learners' apps cannot be reached through it. The lab's own ports are refused.
* After the first request a cookie and the `Referer` remember the target, so root-relative URLs in the learner's app (`/app.js`,
  `fetch('/api/todos')`) work as on localhost. Redirects stay inside the preview; WebSockets (live reload) are passed through.
* Production: put the preview listener behind its own host name (for example `preview.example.org`), set `TERM_PREVIEW_URL` to it,
  and add it to the core's `VTL_PREVIEW_FRAME_SRC`. **Do not** publish it under the same host and port as the lab. With the defaults
  the listener is loopback-only; set `TERM_PREVIEW_HOST=0.0.0.0` when learners use browsers on other machines.

## Tests

```bash
cd vtl/microservices/terminal
node --test tests/unit.test.mjs                 # fast, no network
node --test tests/e2e.test.mjs                  # real PTY, sandbox, npm and pip installs (skips installs when offline)
node --test tests/gateway.test.mjs              # core login token -> proxy -> shell, HTTP and WebSocket
node --test tests/project.test.mjs              # fixes + a student's whole workflow: git repo, project, run, browser preview
npm i --no-save jsdom && node --test tests/ui.test.mjs   # browser modules in jsdom against the real service
```

## Known limits

* The main flow (open terminal, click a file, run an app, see it in Preview) was exercised in real Chromium. Drag and drop and small
  screens still deserve a manual pass.
* Learners share the machine's network, so two learners cannot both listen on the same port: each has a private `$PORT`, and
  apps that hard-code 3000 or 5000 collide when a classmate already runs one (the terminal says what to do). Apps that call
  `http://localhost:4000` from browser JavaScript cannot work through a remote preview; use relative URLs (`/api/...`).
* Preview needs Linux `/proc` and at least one open terminal of the learner. No GPU. PyTorch is CPU only.
* Terminals do not survive a restart of the service (workspaces do).
* Memory is polled (default every 5 s), so a very fast allocation can briefly exceed the limit before it is stopped.
