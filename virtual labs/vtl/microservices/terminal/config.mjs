// Terminal microservice configuration. Everything is overridable by environment variable; defaults are safe for local development.
import os from "node:os";
import path from "node:path";

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));
const bool = (v, d) => (v === undefined || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));
const list = (v, d) =>
  v === undefined || v === ""
    ? d
    : String(v)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

export const DEFAULT_ALLOWED_HOSTS = [
  "registry.npmjs.org",
  "*.npmjs.org",
  "registry.yarnpkg.com",
  "pypi.org",
  "files.pythonhosted.org",
  "*.pythonhosted.org",
  "github.com",
  "codeload.github.com",
  "raw.githubusercontent.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "conda.anaconda.org",
  "crates.io",
  "static.crates.io",
  "index.crates.io",
  "download.pytorch.org",
  "huggingface.co",
  "cdn-lfs.huggingface.co",
  "cdn-lfs.hf.co",
  "cdn.jsdelivr.net",
];

export function loadConfig(env = process.env, overrides = {}) {
  const dataDir = path.resolve(env.TERM_DATA || path.join(process.cwd(), "terminal-data"));
  const cfg = {
    port: num(env.TERM_PORT, 4200),
    host: env.TERM_HOST || "127.0.0.1",
    proxyPort: num(env.TERM_PROXY_PORT, 4201),
    dataDir,
    workspacesDir: path.join(dataDir, "workspaces"),
    auditFile: path.join(dataDir, "audit.jsonl"),
    secret: env.VTL_SECRET || "dev-secret-change-me",
    serviceKey: env.TERM_SERVICE_KEY || "",
    // How the gateway is reached from inside a shell (used by the `vtl` command line tool).
    vtlApi: env.TERM_VTL_API || env.VTL_API || "http://127.0.0.1:4100/api/v1",
    publicBase: env.TERM_PUBLIC_BASE || "",

    // Isolation: 'auto' picks the strongest available profile, or force one of userns | none.
    sandbox: env.TERM_SANDBOX || "auto",
    allowUnsafe: bool(env.TERM_ALLOW_UNSAFE, false), // permit the weak 'none' profile when production
    sandboxUid: num(env.TERM_SANDBOX_UID, 10001),
    sandboxGid: num(env.TERM_SANDBOX_GID, 10001),
    shell: env.TERM_SHELL || "/bin/bash",
    python: env.TERM_PYTHON || "python3",

    // Limits per learner
    maxSessionsPerUser: num(env.TERM_MAX_SESSIONS, 4),
    maxSessionsTotal: num(env.TERM_MAX_SESSIONS_TOTAL, 200),
    maxLifetimeMin: num(env.TERM_MAX_LIFETIME_MIN, 8 * 60),
    idleKillMin: num(env.TERM_IDLE_KILL_MIN, 60),
    detachedKillMin: num(env.TERM_DETACHED_KILL_MIN, 30),
    scrollbackBytes: num(env.TERM_SCROLLBACK_BYTES, 256 * 1024),
    diskQuotaMb: num(env.TERM_DISK_QUOTA_MB, 2048),
    diskHardFactor: num(env.TERM_DISK_HARD_FACTOR, 1.25),
    memLimitMb: num(env.TERM_MEM_LIMIT_MB, 2048),
    cpuSecondsLimit: num(env.TERM_CPU_SECONDS, 3600),
    maxProcesses: num(env.TERM_MAX_PROCS, 512),
    maxFileSizeMb: num(env.TERM_MAX_FILE_MB, 512),
    maxOpenFiles: num(env.TERM_MAX_OPEN_FILES, 4096),
    inputRateBytesPerSec: num(env.TERM_INPUT_RATE, 64 * 1024),
    uploadLimitMb: num(env.TERM_UPLOAD_MB, 64),
    editLimitKb: num(env.TERM_EDIT_KB, 1024),
    watchdogMs: num(env.TERM_WATCHDOG_MS, 5000),
    quotaScanMs: num(env.TERM_QUOTA_SCAN_MS, 60000),

    // Network policy for package managers
    egressMode: env.TERM_EGRESS || "proxy", // proxy | open | none
    allowedHosts: list(env.TERM_ALLOWED_HOSTS, DEFAULT_ALLOWED_HOSTS),
    extraAllowedHosts: list(env.TERM_EXTRA_ALLOWED_HOSTS, []),
    egressBytesPerUserMb: num(env.TERM_EGRESS_MB, 4096),

    // Ports: every learner gets $PORT = portBase + n, and previews are only served for ports the learner's own programs listen on.
    portBase: num(env.TERM_PORT_BASE, 4300),
    portSpan: num(env.TERM_PORT_SPAN, 2000),
    previewMode: env.TERM_PREVIEW || "on", // on | off
    previewPort: num(env.TERM_PREVIEW_PORT, 4202), // separate origin for learners' web apps (see preview.mjs)
    previewHost: env.TERM_PREVIEW_HOST || env.TERM_HOST || "127.0.0.1",
    previewPublicBase: (env.TERM_PREVIEW_URL || "").replace(/\/$/, ""), // e.g. https://preview.example.org (reverse proxy in production)

    // Packages
    pipIndexUrl: env.TERM_PIP_INDEX || "",
    npmRegistry: env.TERM_NPM_REGISTRY || "",
    // Certificate bundle for TLS (needed behind an inspecting corporate proxy). Defaults to what the host already uses.
    caBundle:
      env.TERM_CA_BUNDLE ||
      env.NODE_EXTRA_CA_CERTS ||
      env.SSL_CERT_FILE ||
      process.env.NODE_EXTRA_CA_CERTS ||
      process.env.SSL_CERT_FILE ||
      "",
    installTimeoutMin: num(env.TERM_INSTALL_TIMEOUT_MIN, 20),
    maxConcurrentInstalls: num(env.TERM_MAX_INSTALLS, 3),
    ...overrides,
  };
  cfg.allHosts = [...cfg.allowedHosts, ...cfg.extraAllowedHosts];
  cfg.hostname = os.hostname();
  return cfg;
}

export const ROLE_LIMITS = {
  student: { sessions: 1.0, disk: 1.0 },
  trainer: { sessions: 1.5, disk: 2.0 },
  admin: { sessions: 2.0, disk: 4.0 },
};

export const limitsFor = (cfg, role) => {
  const r = ROLE_LIMITS[role] || ROLE_LIMITS.student;
  return {
    sessions: Math.max(1, Math.round(cfg.maxSessionsPerUser * r.sessions)),
    diskQuotaMb: Math.round(cfg.diskQuotaMb * r.disk),
    memLimitMb: cfg.memLimitMb,
    cpuSeconds: cfg.cpuSecondsLimit,
    processes: cfg.maxProcesses,
    maxFileMb: cfg.maxFileSizeMb,
  };
};
