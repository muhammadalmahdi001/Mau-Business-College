// B12-007 (LC-535): the deployment map of the split. Produces the exact commands, environment, ports, service accounts and systemd units for the five parts (web UI, application API, media layer, recording worker, audit service) plus the background job worker, so an operator can place each on its own host or account.
import { multi, sget } from '../../../lib/b12.js';
const unit = (name, desc, exec, env = {}, user = 'measur') =>
  `[Unit]\nDescription=${desc}\nAfter=network-online.target\n\n[Service]\nUser=${user}\nWorkingDirectory=/opt/measur-live-class\n${Object.entries(
    env,
  )
    .map(([k, v]) => `Environment=${k}=${v}`)
    .join(
      '\n',
    )}\nExecStart=/usr/bin/node ${exec}\nRestart=always\nRestartSec=2\nNoNewPrivileges=true\nProtectSystem=strict\nReadWritePaths=/var/lib/measur\n\n[Install]\nWantedBy=multi-user.target\n`;
export const topology = ({
  data = '/var/lib/measur',
  apiPort = 3000,
  uiPort = 8080,
  sfuUrl = process.env.LC_SFU_URL || null,
} = {}) => {
  const parts = [
    {
      name: 'api',
      layer: 'application API',
      command: 'server.js',
      env: { LC_ROLE: 'api', PORT: apiPort, LC_DATA_DIR: data },
      user: 'measur',
      owns: 'the data file, the ledger writer, sessions, SSE',
      sharedState: true,
    },
    {
      name: 'job-worker',
      layer: 'background jobs',
      command: `tools/job-worker.js --api http://127.0.0.1:${apiPort} --key-file ${data}/internal.key`,
      env: {},
      user: 'measur-jobs',
      owns: 'nothing (stateless; drives automations over the internal API)',
    },
    {
      name: 'static-host',
      layer: 'web UI',
      command: `tools/static-host.js --port ${uiPort} --api http://127.0.0.1:${apiPort} --dir frontend --key-file ${data}/internal.key`,
      env: {},
      user: 'measur-web',
      owns: 'nothing (static files + /api forwarding); can be replaced by nginx or a CDN',
    },
    {
      name: 'audit-service',
      layer: 'audit service',
      command: `tools/audit-service.js --ledger ${data}/ledger --anchor /mnt/anchor --keys /etc/measur-audit/keys --out ${data}/audit-service`,
      env: {},
      user: 'measur-audit',
      owns: 'the checkpoint signing key; reads the ledger read-only',
    },
    {
      name: 'media',
      layer: 'media layer',
      command: sfuUrl ? 'external SFU at ' + sfuUrl : 'external SFU (LiveKit) + TURN, see deploy/',
      env: {},
      user: 'livekit',
      owns: 'RTP media only; no application data',
      external: true,
    },
    {
      name: 'recording-worker',
      layer: 'recording workers',
      command: 'external egress workers (B10-020) uploading signed chunks to the API',
      env: {},
      user: 'egress',
      owns: 'temporary media files; uploads through signed tickets',
      external: true,
    },
  ];
  const nginx = `server {\n  listen 443 ssl;\n  location /api/ { proxy_pass http://127.0.0.1:${apiPort}; proxy_http_version 1.1; proxy_buffering off; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }\n  location / { root /opt/measur-live-class/frontend; try_files $uri /index.html; }\n}\n`;
  return {
    parts,
    systemd: Object.fromEntries(
      parts
        .filter(p => !p.external)
        .map(p => [
          `measur-${p.name}.service`,
          unit(p.name, 'MAU Business College Live Class ' + p.layer, p.command, p.env, p.user),
        ]),
    ),
    nginx,
    rules: [
      'only the api process may write the data file and the ledger',
      'the audit service key folder is readable only by the audit account',
      'job-worker and static-host hold no business data',
      'the internal key (data/internal.key) is shared by api, job-worker and static-host only',
    ],
  };
};
export default multi({
  id: 'split-topology',
  code: 'B12-007',
  group: 'arch12',
  order: 6007,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-535': [
      'B',
      'Web UI host, application API, job worker and audit service run as separate OS processes (tools/split-run.js, LC_ROLE=api), each with its own account and restart policy; the media layer and recording workers are separate external services. The data file stays single-writer in the API process; a second API instance needs the PostgreSQL store (black box)',
    ],
  },
  name: 'Split deployment map and launcher',
  summary:
    'Shows how to run the UI host, API, job worker and audit service as separate processes (node tools/split-run.js does it on one machine and restarts anything that exits) and generates systemd units and an nginx config for putting each on its own account or host. The media layer and recording workers are listed as external services.',
  actions: [
    sget(
      'Deployment map',
      '/api/v1/b12/arch/topology',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b12/arch/topology', { need: 'admin' }, () => ({
      result: topology({ data: ctx.cfg.dataDir }),
    }));
  },
});
