// B6-088: a STRIDE threat register in which each line names the control that answers it and checks, on the running system, whether that control is loaded.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'threat-model-register',
  code: 'B6-088',
  group: 'docs6',
  order: 753,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Threat model register with live control checks',
  closes: {
    'LC-615': [
      'P',
      'Threat register generated with live control checks; a facilitated threat-modelling session is still needed',
    ],
  },
  limit:
    'The threats are the common ones for a live-class system, written by the builders. A facilitated session with the college’s security owner must confirm the list and add institution-specific threats.',
  summary:
    'Each row: threat, STRIDE category, the control (service) that addresses it and whether that control is active here right now.',
  actions: [
    get(
      'Register',
      '/api/v1/b6/docs/threats',
      tbl('rows', 'id|Id', 'stride|STRIDE', 'threat|Threat', 'control|Control', 'active|Active|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const has = id => ctx.services.some(s => s.id === id);
    ctx.route('GET', '/api/v1/b6/docs/threats', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const T = [
        ['T1', 'Spoofing', 'Stolen access token reused', 'refresh-token-rotation'],
        ['T2', 'Spoofing', 'Privileged account without a second factor', 'mfa-enrolment-enforcer'],
        ['T3', 'Tampering', 'Ledger history rewritten', 'chain-rewrite-detector'],
        ['T4', 'Tampering', 'Recording file replaced', 'recording-immutability-guard'],
        ['T5', 'Tampering', 'Captured admin request replayed', 'persistent-replay-guard'],
        ['T6', 'Repudiation', 'Admin denies a bulk export', 'dual-control-export'],
        ['T7', 'Information disclosure', 'Leaked CSV export', 'export-watermark'],
        ['T8', 'Information disclosure', 'Shared TURN password exposed', 'turn-credential-minter'],
        [
          'T9',
          'Information disclosure',
          'Anonymous poll answers linked to people',
          'anonymous-poll-unlinker',
        ],
        ['T10', 'Denial of service', 'Request or stream flooding', 'request-resource-limits'],
        ['T11', 'Denial of service', 'Overload during class', 'degraded-mode-controller'],
        ['T12', 'Elevation of privilege', 'Camera sent without permission', 'sdp-publish-guard'],
        ['T13', 'Elevation of privilege', 'Malicious upload', 'upload-content-sniffer'],
        ['T14', 'Tampering', 'Server clock manipulated', 'time-sync-monitor'],
        [
          'T15',
          'Information disclosure',
          'Server-side request forgery via configured URLs',
          'integration-endpoint-guard',
        ],
      ];
      return {
        rows: T.map(([id, stride, threat, control]) => ({
          id,
          stride,
          threat,
          control,
          active: has(control),
        })),
      };
    });
  },
});
