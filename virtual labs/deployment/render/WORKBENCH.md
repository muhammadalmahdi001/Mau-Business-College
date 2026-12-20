# Technology workbench on Render (Terminal, NETLAB, AILAB, learner portal)

The backend image also runs VTL's three workbench microservices next to the core. `backend/supervisor.mjs` is PID 1:

| Process | User | Port (127.0.0.1) | Environment |
|---|---|---|---|
| core: VBL + VTL + gateway (`launcher/platform.mjs`) | `mau` | 8000 / 4100 / `$PORT` | all platform secrets |
| NETLAB (network simulator) | `lab` | 4400 | clean: `VTL_SECRET` only |
| AILAB (machine learning) | `lab` | 4300 | clean: `VTL_SECRET` only |
| Terminal (shells, files, packages, preview) | `term` | 4200 (+4201 egress proxy, 4202 preview) | clean: `VTL_SECRET` only |

VTL core already proxies `/api/v1/{terminal,ailab,netlab}/*`, `/ailab/ui/`, `/netlab/ui/` and `/ws/*` to those ports. Two things were missing and are added at image build time by `patches/workbench.mjs` (the delivered files stay untouched; the build fails if an anchor changes):

* the gateway refused every VTL API call except a short allow-list, and served only its curated UI. It now also lets `learner/*`, `terminal/*`, `ailab/*`, `netlab/*` through (the lab authenticates each call) and serves `/vtl/learner/`, `/vtl/ailab/ui/`, `/vtl/netlab/ui/` from the lab. `/auth/*`, `/portal/*`, `/autopilot/*` and hidden service ids stay refused.
* the labs home page gets a **Technology workbench** tile (`/vtl/learner/`).

## Isolation
Learners' shells and AILAB notebooks never run as the core's user. Directories under `/data` are mode 700 per service; the Terminal additionally uses user/mount/pid namespaces when the platform allows them (it logs `"sandbox":"userns"` at start; if it logs `none` the service refuses to open shells in production unless `TERM_ALLOW_UNSAFE=1` is set, which is not recommended). Shell environments are scrubbed (no `MAU_*`). The network is not restricted: a shell can reach anything the container can.

## Sizing
Idle, the whole backend needs roughly 500-600 MB of RAM (core ~350 MB, workbench ~215 MB) and every AILAB job, terminal and NETLAB simulation adds to it. A 512 MB instance (Free or Starter) will be killed under load; use at least a 2 GB instance (Render "Standard"). Limits are set low in `supervisor.mjs` (terminals per learner, memory per terminal, AILAB workers and heap) and can be raised through environment variables of the same names once there is headroom. `MAU_VTL_WORKBENCH=netlab,terminal` (or any subset) turns services off.
