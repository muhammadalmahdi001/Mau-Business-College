# VTL AILAB: the deep-lab microservice

AILAB is a standalone, zero-dependency Node service (`vtl/microservices/ailab`) that gives every learner a real machine-learning
lab: datasets, training, tuning, AutoML, explainability, fairness and drift audits, forecasting, NLP, a transformer language
model, reinforcement learning, a model registry with online serving, and live streaming of everything that happens.
It sits beside the existing 28 AIL units in `vtl/services/ailab`, which are untouched.

Everything is implemented from first principles in this folder (autograd, optimisers, trees, SVM, GMM, t-SNE, ARIMA, ...). There are no
simulated results: each algorithm is verified against problems with a planted ground truth (see Testing).

## Run it

```
cd vtl/microservices/ailab
node server.mjs                       # http://127.0.0.1:4300, console at /ailab/ui
AIL_PORT=4300 AIL_WORKERS=4 VTL_SECRET=... node server.mjs
```

The VTL core proxies it so the browser keeps one origin: `/api/v1/ailab/*`, `/ailab/ui/*` and the socket `/ws/ailab`
(set `VTL_AILAB_URL`, default `http://127.0.0.1:4300`, `off` to disable). Auth is the same signed VTL token as the terminal service.
In production the server refuses to start without a strong `VTL_SECRET`.

## Architecture

| Layer | Files |
|---|---|
| Numerics | `rng`, `special`, `linalg`, `tensor` (reverse-mode autograd, N-d broadcasting, batched matmul), `layers` (Linear, LayerNorm, BatchNorm, attention, transformer, GRU, GPT), `optim` (SGD/Adam/AdamW/RMSprop/Adagrad/Lion, 8 LR schedules, L-BFGS, Nelder-Mead) |
| Data | `dataset` (CSV, type inference, profiling, leakage warnings, splits), `preprocess` (serialisable design plan fitted on training rows only), `synth` (14 generators with known truth) |
| Models | `linear` (OLS with inference, ridge, lasso, elastic net, paths, logistic), `trees` (CART + pruning, forest + OOB, second-order boosting, isolation forest), `instance` (KD-tree k-NN, naive Bayes, LDA/QDA), `svm` (SMO + Platt), `cluster`, `decomp`, `neural`, `lm`, `nlp`, `timeseries`, `rl` |
| Lab | `models` (catalogue + typed schemas), `validation` (CV, grid/random/TPE/halving search, curves, tests), `automl`, `explain`, `fairness`, `drift` |
| Service | `store`, `datasets`, `experiments`, `modelreg`, `serving`, `realtime`, `jobs` + `worker` + `tasks`/`tasks2`, `notebook`, `app`, `server` |

### Jobs and workers
Every long task is a job run in a **worker thread**, so training never blocks HTTP or sockets. Per-learner running and queue limits,
priority queue, cooperative cancellation through a shared flag (hard terminate after a grace period), wall-clock timeouts,
crash replacement, memory limits per worker, restart recovery (unfinished jobs become `interrupted`). Each job is tracked as an
experiment run automatically, streams `progress`, `metrics`, `log` and task events, and can register its model.

Job types: `profile train tune automl cv explain drift fairness batch_predict cluster embed anomaly forecast train_lm playground rl nlp notebook`.

### Realtime
`/ws/ailab?token=...` speaks `{t:'sub',topic,since}`. Topics: `job:<id>`, `run:<id>`, `model:<owner>.<name>`, `user:<id>`.
Each topic keeps a replay ring, so reconnecting with the last `seq` resumes without loss; slow consumers are dropped, not buffered.
SSE is available at `GET /jobs/:id/stream` (honours `Last-Event-ID`).

### Registry and serving
Immutable versions with SHA-256 integrity checks on every load, stages (`none -> staging -> production -> archived`, one production
version), model cards, lineage, export/import. Serving validates raw JSON records against the training plan, applies calibration
and thresholds, returns probabilities / conformal intervals / Shapley explanations, supports A/B, shadow and canary routing with
automatic rollback, delayed-label feedback (live accuracy, DDM/Page-Hinkley concept-drift alerts), latency percentiles and input drift (PSI)
against the training baseline.

## API (all under `/api/v1/ailab`, `GET /routes` lists everything)

Datasets `/datasets` (+`/upload`, `/:id/preview|profile|derive|download`) - Jobs `/jobs` (+`/:id/result|events|stream`) -
Experiments `/experiments`, `/runs` (+compare, metrics, artifacts) - Models `/models` (+`/:name/versions/:v/stage`, `card`, `lineage`, `compare`,
`export`, `schema`, `predict`, `feedback`, `monitor`, `routing`, `log`) - Tools `/tools/metrics|compare-samples|fairness|series` -
Staff `/admin/overview|users|jobs|audit`. Trainers and admins may read learners' work with `?owner=<userId>`.

## Configuration (environment)
`AIL_PORT AIL_HOST AIL_DATA VTL_SECRET AIL_SERVICE_KEY AIL_WORKERS AIL_WORKER_HEAP_MB AIL_JOB_TIMEOUT_S AIL_MAX_QUEUE_PER_USER AIL_MAX_RUNNING_PER_USER
AIL_USER_QUOTA_MB AIL_DATASET_MAX_ROWS AIL_DATASET_MAX_MB AIL_JOB_BURST AIL_JOB_RATE AIL_UPLOAD_BURST AIL_UPLOAD_RATE AIL_API_BURST AIL_API_RATE AIL_SERVING_RATE AIL_NOTEBOOK`.

## Honest limits
* Notebook cells (`vm` context in a worker, no env, no `eval`/`Function`, CPU timeout, output cap) are a **convenience boundary, not a
  security boundary**; Node `vm` can be escaped by a determined attacker. They are off by default in production (`AIL_NOTEBOOK=on` to enable).
  For untrusted code use the terminal service's OS-level sandbox.
* Pure-JavaScript training is for lab-scale data (tens of thousands of rows, models of up to a few million parameters). Hard limits are enforced
  (SVM 8000 rows, t-SNE 2500, hierarchical 3000, uploads 64 MB by default).
* Serving statistics and the feedback window live in process memory and reset on restart; routing, models, logs and the audit chain persist.
* Fairness metrics describe model behaviour; they are not legal findings, and several criteria cannot hold simultaneously when base rates differ.
* The ensemble score from AutoML is measured on the out-of-fold predictions used to choose its weights, so it is slightly optimistic; the report says so.

## Testing
`node --test --test-concurrency=1 tests/` runs four suites: numerics (finite-difference gradient checks for every autograd op, causality of the
transformer, optimiser convergence), models (each estimator learns known problems and round-trips through JSON), lab (CV, search, AutoML,
explanations, fairness, drift, forecasting, NLP, RL, language model, with planted truths) and service (real workers over HTTP, WebSocket and SSE:
training, registry, serving, canary rollback, cancellation, quotas, recovery, proxy, notebook fencing).

## Console (new frontend)

`/ailab/ui` is a full single-page console served by this service (and proxied by the core at the same path).
It signs in from the portal session automatically (shared `sessionStorage['vtl-token']`), and derives its API and socket paths
from its own address, so it also works under `VTL_BASE_PATH`.
Screens: overview, datasets (rows, profile, charts, suggested fixes, prepare, compare), train studio, explore, evaluate,
jobs with live streaming, experiments and runs, model registry with serving and monitoring, algorithms, glossary,
tools and notebook, and service admin. See `FRONTEND_NOTES.md`.
