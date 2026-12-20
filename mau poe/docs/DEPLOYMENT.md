# Deploying the PoE service

The service is one Node process that owns one data directory. It serves the app, the API, and the background work (reminders, exports,
webhooks) itself. There is no separate database to install.

## What you need
- Node 22 (or Docker), one persistent disk for the data directory, and https in front (Caddy, nginx or your ingress).
- One instance per data directory. The journal has a single-writer lock; a second process on the same directory refuses to start.

## Option A: Docker Compose (simplest)
```
cp .env.example .env            # fill in POE_SECRET, POE_PUBLIC_URL, POE_CORS_ORIGINS, POE_METRICS_TOKEN
docker compose run --rm poe node dist-server/main.mjs check-config
docker compose up -d --build
docker compose run --rm poe node dist-server/main.mjs add-user admin 'a-long-password' institution_admin,system_admin admin-1
POE_URL=https://poe.example.ac.ke POE_SMOKE_USER=admin POE_SMOKE_PASSWORD='a-long-password' node bin/smoke.mjs
```
`add-user` opens the data directory, so run it while the service is stopped, or run it before the first start.

## Option B: a plain server
```
npm ci && npm run build
sudo install -d /opt/poe && sudo cp -r dist-server dist-app bin /opt/poe/
sudo cp deploy/systemd/poe.service /etc/systemd/system/ && sudo systemctl enable --now poe
```
Put the settings in `/etc/poe/poe.env` (same names as `.env.example`). Use `deploy/nginx/poe.conf` as a starting point for the proxy.

## Option C: Kubernetes
`deploy/k8s/poe.yaml` has the Deployment (1 replica, `Recreate`), PVC, Service and Ingress. Create the secret first (command at the top of the file).

## Settings that matter
| Setting | Why |
|---|---|
| `POE_SECRET` | Signs tokens and derives every key. At least 32 random characters. **Back it up; losing it loses backups and API keys.** |
| `POE_TRUSTED_PROXIES` | Without it the service ignores `X-Forwarded-For`, so everyone behind your proxy shares one rate-limit budget. With it set, only those proxies are believed. |
| `POE_CORS_ORIGINS` | The portal's origin(s). Exact, https only in production. `*` is refused in production. |
| `POE_METRICS_TOKEN` | Needed to read `/metrics` from anywhere but localhost. |
| `POE_STATIC_DIR` | `dist-app` after `npm run build:app`. (The older `dist` folder is the staff console only.) |

The server checks all of these at start and lists every problem by name. In production it refuses to start with `POE_ALLOW_DEV_ACTOR` or `POE_SEED_DEMO` on.

## After every deploy
1. `GET /readyz` returns 200.
2. `node bin/smoke.mjs` passes (add `POE_SMOKE_ORIGIN=https://portal...` to check CORS).
3. Platform screen shows no dead jobs.

## Upgrading
Build the new image, stop the old container (it finishes the work in progress, up to `POE_SHUTDOWN_GRACE_MS`), start the new one on the same volume. The journal format is unchanged in F8, so rolling back is the same steps with the old image.

## Moving settings between installs
Settings screen, "Download what is in force" on staging, "Load from a file" on production. The bundle is signed with the install's secret, so **staging and production must use the same `POE_SECRET`** for a bundle to import, or the import is refused. Loaded settings arrive as drafts and still need a second person's approval.
