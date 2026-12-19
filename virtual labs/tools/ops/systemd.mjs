#!/usr/bin/env node
// @ts-check
// INT-179 (PRD-OPS-06): systemd units for the three processes (plus the VBL workers), generated from one place. Ordered start (VBL and VTL
// before the gateway; the gateway Wants them but a lab that is down does not stop the platform), restart policy, resource limits, sandboxing,
// reload on `systemctl reload mau-gateway` (SIGHUP, INT-167), one env file. Use `systemd-analyze verify` on the output.
//   node tools/ops/systemd.mjs --out DIR [--prefix /opt/mau] [--user mau] [--envfile /etc/mau/mau.env] [--node /usr/bin/node] [--python /usr/bin/python3]
import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
export function units({
  prefix = "/opt/mau",
  user = "mau",
  envFile = "/etc/mau/mau.env",
  node = "/usr/bin/node",
  python = "/usr/bin/python3",
  dataDir = "/var/lib/mau",
} = {}) {
  const hard = `NoNewPrivileges=true\nPrivateTmp=true\nProtectSystem=strict\nProtectHome=true\nReadWritePaths=${dataDir}\nProtectKernelTunables=true\nProtectControlGroups=true\nRestrictSUIDSGID=true\nLockPersonality=true\nCapabilityBoundingSet=\nRestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`;
  const svc = (desc, { exec, wd, after = [], wants = [], extra = "", mem = "1G", reload = "" }) =>
    `[Unit]\nDescription=${desc}\nDocumentation=file://${prefix}/README.md\nAfter=network-online.target ${after.join(" ")}\nWants=network-online.target ${wants.join(" ")}\nPartOf=mau.target\nStartLimitIntervalSec=300\nStartLimitBurst=10\n\n[Service]\nType=simple\nUser=${user}\nGroup=${user}\nWorkingDirectory=${wd}\nEnvironmentFile=${envFile}\nEnvironment=MAU_DATA_DIR=${dataDir}\nExecStart=${exec}\n${reload}Restart=on-failure\nRestartSec=3\nTimeoutStopSec=20\nKillSignal=SIGTERM\nLimitNOFILE=65536\nMemoryMax=${mem}\nTasksMax=512\n${hard}\n${extra}\n[Install]\nWantedBy=mau.target\n`;
  const out = {
    "mau-vbl.service": svc("MAU Virtual Business Lab (VBL)", {
      exec: `${python} -m vbl.api.wsgi --host 127.0.0.1 --port 8000`,
      wd: `${prefix}/vbl/backend`,
      extra: "Environment=PYTHONDONTWRITEBYTECODE=1\n",
    }),
    "mau-vtl.service": svc("MAU Virtual Technology Lab (VTL)", {
      exec: `${node} core/server.mjs`,
      wd: `${prefix}/vtl`,
      extra: "Environment=VTL_BASE_PATH=/vtl\nEnvironment=PORT=4100\n",
    }),
    "mau-gateway.service": svc("MAU integration gateway (the only published port)", {
      exec: `${node} integration/gateway/main.mjs`,
      wd: prefix,
      after: ["mau-vbl.service", "mau-vtl.service"],
      wants: ["mau-vbl.service", "mau-vtl.service"],
      mem: "512M",
      reload: "ExecReload=/bin/kill -HUP $MAINPID\n",
    }),
    "mau-vbl-webhooks.service": svc("MAU VBL webhook delivery worker", {
      exec: `${python} tools/webhook_worker.py --interval 5`,
      wd: `${prefix}/vbl/backend`,
      after: ["mau-vbl.service"],
      wants: ["mau-vbl.service"],
      mem: "256M",
      extra: "Environment=PYTHONDONTWRITEBYTECODE=1\n",
    }),
    "mau.target": `[Unit]\nDescription=MAU Virtual Practical Platform\nWants=mau-vbl.service mau-vtl.service mau-gateway.service mau-vbl-webhooks.service\nAfter=network-online.target\n\n[Install]\nWantedBy=multi-user.target\n`,
  };
  out["mau.env.example"] =
    `# /etc/mau/mau.env (mode 0600, owner root). Native variable names, because systemd has no launcher to translate MAU_* into VBL_*/VTL_*.\nMAU_ENV=production\nNODE_ENV=production\nMAU_PUBLIC_URL=https://vbl.mau.ac.ke\nMAU_TRUST_PROXY=1\nMAU_GATEWAY_HOST=127.0.0.1\nMAU_GATEWAY_PORT=8080\nMAU_VBL_PORT=8000\nMAU_VTL_PORT=4100\nMAU_INTEGRATION_DB=${dataDir}/integration/integration.db\nVBL_DB=${dataDir}/vbl/vbl.db\nVTL_DATA=${dataDir}/vtl\nVBL_SECRET=change-me-32+\nVBL_DATA_KEY=change-me-32+\nVTL_SECRET=change-me-32+\nVTL_PORTAL_JWT_SECRET=same-as-MAU_VTL_PORTAL_JWT_SECRET\nVTL_PORTAL_SECRET=same-as-MAU_VTL_PORTAL_SECRET\nMAU_VTL_PORTAL_JWT_SECRET=change-me-32+\nMAU_VTL_PORTAL_SECRET=change-me-32+\nMAU_EVENT_SECRET_VBL=change-me-32+\nMAU_EVENT_SECRET_VTL=change-me-32+\nMAU_EVENT_SECRET_PORTAL=change-me-32+\nMAU_VBL_WEBHOOK_SECRET=change-me-32+\nMAU_SECRETS_KEY=change-me-32+\n# the rest: see documentation/deployment/ENVIRONMENT_REFERENCE.md\n`;
  return out;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2),
    val = (f, d) => {
      const i = a.indexOf(f);
      return i >= 0 ? a[i + 1] : d;
    },
    out = val("--out", "deployment/systemd");
  mkdirSync(out, { recursive: true });
  const u = units({
    prefix: val("--prefix", "/opt/mau"),
    user: val("--user", "mau"),
    envFile: val("--envfile", "/etc/mau/mau.env"),
    node: val("--node", "/usr/bin/node"),
    python: val("--python", "/usr/bin/python3"),
  });
  for (const [n, t] of Object.entries(u)) writeFileSync(join(out, n), t);
  console.log(`wrote ${Object.keys(u).length} files to ${out}`);
}
