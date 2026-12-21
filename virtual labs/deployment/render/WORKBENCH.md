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
* the platform's Virtual Technology Lab tile opens the learner portal (`/vtl/learner/`), and a second **Lab command terminal** tile opens its guided command runner (`/vtl/learner/#/terminal/labs`). The LMS Labs dashboard also deep-links to the 18 named practice areas, AI Lab, NETLAB projects and trainer review.

## Isolation
Learners' shells and AILAB notebooks never run as the core's user. Directories under `/data` are mode 700 per service; the Terminal additionally uses user/mount/pid namespaces when the platform allows them. Shell environments are scrubbed (no `MAU_*`). The network is not restricted: a shell can reach anything the container can.

## Sizing
Measured on a 512 MB Render instance with the core, NETLAB and AILAB running and idle: about 250 MB. Every AILAB job, NETLAB simulation and terminal adds to that, so a class working at the same time needs a larger instance (Render "Standard", 2 GB, is the comfortable choice). Limits are set low in `supervisor.mjs` (terminals per learner, memory per terminal, AILAB workers and heap) and can be raised through environment variables of the same names once there is headroom. `MAU_VTL_WORKBENCH=netlab,terminal` (or any subset) turns services off.

## The Terminal on Render
Render containers do not allow user namespaces, so the Terminal's isolation layer cannot be used and the supervisor does not start it (the log says so). `TERM_ALLOW_UNSAFE=1` starts it without namespaces: shells still run as the unprivileged `term` user with a scrubbed environment, resource limits and no access to the platform's data, but all learners share one account, so they can read each other's workspaces and see each other's processes. Use it only if you accept that; otherwise run the Terminal on a host that allows namespaces (a VM, or Docker with user namespaces enabled).
