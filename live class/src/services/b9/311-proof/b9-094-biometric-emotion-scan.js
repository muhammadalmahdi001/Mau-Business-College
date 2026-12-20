// B9-094: static scan of server and browser code for face detection, emotion analysis and similar biometric tooling (LC-406).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drillSvc } from '../../../lib/b9.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const walk = (d, o = []) => {
  if (!fs.existsSync(d)) return o;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') walk(p, o);
    } else if (/\.(js|mjs|html|css|json)$/.test(e.name)) o.push(p);
  }
  return o;
};
export const BANNED = [
  ['FaceDetector API', /FaceDetector/],
  ['face-api libraries', /face-?api\b/i],
  ['MediaPipe', /mediapipe/i],
  ['TensorFlow.js', /tensorflow|tfjs/i],
  ['emotion analytics vendors', /affectiva|emotion[ -]?(recogni|detect|analy|monitor)/i],
  ['facial analysis terms', /faceLandmarks|detectFaces|facial[ -]?(recogni|analy)/i],
  ['gaze or attention tracking', /eye[- ]?track|gaze[- ]?track|webgazer/i],
];
export default drillSvc({
  id: 'biometric-emotion-scan',
  code: 'B9-094',
  order: 2094,
  noGuard: true,
  path: '/api/v1/b9/proof/biometric-scan',
  closes: {
    'LC-406': [
      'B',
      'Source scan finds no biometric identification or emotion-monitoring code in the server or browser files',
    ],
  },
  name: 'Biometric and emotion-monitoring scan: none by default',
  summary:
    'Reads every JavaScript, HTML, CSS and JSON file of the server and the browser app (this scanner’s own file excluded) and looks for face detection, emotion analytics, gaze tracking and machine-vision libraries. Each family must have zero matches; any hit is listed with its file. It is a static check of the code that ships, not a guarantee about code added later.',
  async run(ctx, r, chk) {
    const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'frontend'))].filter(
      f => !/b9-094-/.test(f),
    );
    chk('files scanned', '> 100', files.length, files.length > 100);
    const src = files.map(f => [f, fs.readFileSync(f, 'utf8')]);
    for (const [name, rx] of BANNED) {
      const hits = src.filter(([, t]) => rx.test(t)).map(([f]) => path.relative(ROOT, f));
      chk(`no ${name}`, 0, hits.length ? hits.slice(0, 3).join(', ') : 0, !hits.length);
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    chk('no third-party packages at all', 0, deps.length, deps.length === 0);
  },
});
