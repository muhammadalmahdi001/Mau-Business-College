// Icon set: 24px outline icons drawn with a 2px stroke. Each icon is path data only, so the file stays small
// and every icon inherits its colour from the surrounding text.
import { svg } from './dom.js';
import { brandLogo } from './brand.js';

const PATHS = {
  home: ['M3 11.5 12 4l9 7.5', 'M5 10v10h5v-6h4v6h5V10'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  camera: ['M4 8h3l2-2h6l2 2h3v11H4z', 'M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
  chart: ['M5 20V10', 'M11 20V4', 'M17 20v-7', 'M3 20h18'],
  flag: ['M6 21V4', 'M6 5h11l-2 4 2 4H6'],
  briefcase: ['M4 8h16v11H4z', 'M9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21c0-4 3.6-6 8-6s8 2 8 6'],
  users: [
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M2.5 20c0-3.4 2.9-5.5 6.5-5.5s6.5 2.1 6.5 5.5',
    'M16 4.5a3.5 3.5 0 0 1 0 6.6',
    'M18 14.8c2.1.6 3.5 2.3 3.5 5.2',
  ],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20 20-4-4'],
  bell: ['M6 17V11a6 6 0 0 1 12 0v6l2 2H4z', 'M10 21h4'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  'check-circle': ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'm8 12.5 3 3 5-6'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  alert: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7.5v5.5', 'M12 16.5v.5'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v6', 'M12 7.5v.5'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  x: ['M6 6l12 12', 'M18 6 6 18'],
  chevron: ['m6 9 6 6 6-6'],
  'chevron-right': ['m9 6 6 6-6 6'],
  'chevron-left': ['m15 6-6 6 6 6'],
  download: ['M12 4v11', 'm7 11 5 5 5-5', 'M5 20h14'],
  upload: ['M12 16V5', 'm7 9 5-5 5 5', 'M5 20h14'],
  pencil: ['M4 20h4L19 9l-4-4L4 16z', 'm13.5 6.5 4 4'],
  trash: ['M5 7h14', 'M9 7V5h6v2', 'M7 7l1 13h8l1-13'],
  mic: ['M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z', 'M6 12a6 6 0 0 0 12 0', 'M12 18v3'],
  'mic-off': [
    'M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z',
    'M6 12a6 6 0 0 0 12 0',
    'M12 18v3',
    'M4 4l16 16',
  ],
  video: ['M3 7h12v10H3z', 'm15 11 6-3v8l-6-3'],
  'video-off': ['M3 7h12v10H3z', 'm15 11 6-3v8l-6-3', 'M4 4l16 16'],
  screen: ['M3 5h18v12H3z', 'M8 21h8', 'M12 17v4'],
  hand: [
    'M8 12V5.5a1.5 1.5 0 0 1 3 0V11',
    'M11 11V4.5a1.5 1.5 0 0 1 3 0V11',
    'M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 6-6 6-3 0-4.5-1.5-6-4l-1.5-3a1.5 1.5 0 0 1 2.5-1.5L8 14',
  ],
  chat: ['M4 5h16v11H9l-5 4z'],
  poll: ['M5 20V11', 'M12 20V4', 'M19 20v-6'],
  quiz: [
    'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4',
    'M12 18v.5',
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  ],
  board: ['M3 4h18v12H3z', 'M8 20l4-4 4 4', 'M7 10l3-3 3 3 3-3'],
  file: ['M7 3h7l5 5v13H7z', 'M14 3v5h5'],
  'file-text': ['M7 3h7l5 5v13H7z', 'M14 3v5h5', 'M10 13h6', 'M10 17h6'],
  link: [
    'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1',
    'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  ],
  play: ['M7 4.5v15l13-7.5z'],
  pause: ['M8 5v14', 'M16 5v14'],
  stop: ['M6 6h12v12H6z'],
  record: ['M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  settings: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  ],
  shield: ['M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z', 'm9 12 2 2 4-4'],
  lock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  key: ['M14 10a4 4 0 1 0-3.9-4.8', 'M3 21v-3l8-8', 'M6 18H3'],
  globe: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M3 12h18', 'M12 3c3 3 3 15 0 18', 'M12 3c-3 3-3 15 0 18'],
  wifi: ['M3 9a14 14 0 0 1 18 0', 'M6 12.5a9.5 9.5 0 0 1 12 0', 'M9 16a5 5 0 0 1 6 0', 'M12 19.5v.5'],
  signal: ['M5 20v-3', 'M10 20v-7', 'M15 20V9', 'M20 20V4'],
  eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  refresh: ['M20 11a8 8 0 0 0-14-4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14 4l2-2', 'M20 20v-5h-5'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  send: ['m4 12 16-8-6 17-3-7z'],
  pin: ['M9 4h6l-1 6 3 3H7l3-3z', 'M12 13v8'],
  star: ['m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'],
  smile: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8.5 14a4.5 4.5 0 0 0 7 0', 'M9 9.5v.5', 'M15 9.5v.5'],
  message: ['M4 5h16v11H9l-5 4z', 'M8 9h8', 'M8 12h5'],
  sign: ['M4 20h4L19 9l-4-4L4 16z', 'M13 20h7'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  layout: ['M3 4h18v16H3z', 'M3 10h18', 'M10 10v10'],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  server: ['M4 4h16v6H4z', 'M4 14h16v6H4z', 'M8 7h.01', 'M8 17h.01'],
  database: [
    'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z',
    'M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5',
    'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  ],
  log: ['M5 4h14v16H5z', 'M9 9h6', 'M9 13h6', 'M9 17h3'],
  logout: ['M10 4H5v16h5', 'm15 8 4 4-4 4', 'M19 12H9'],
  text: ['M5 6V4h14v2', 'M12 4v16', 'M9 20h6'],
  sun: [
    'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    'M12 2v2',
    'M12 20v2',
    'M4.9 4.9l1.4 1.4',
    'M17.7 17.7l1.4 1.4',
    'M2 12h2',
    'M20 12h2',
    'M4.9 19.1l1.4-1.4',
    'M17.7 6.3l1.4-1.4',
  ],
  moon: ['M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z'],
  loader: ['M12 3a9 9 0 1 0 9 9'],
  caption: ['M3 5h18v14H3z', 'M8 11a2 2 0 1 0 0 3', 'M16 11a2 2 0 1 0 0 3'],
  sliders: [
    'M4 6h10',
    'M18 6h2',
    'M4 12h4',
    'M12 12h8',
    'M4 18h12',
    'M20 18h0',
    'M16 4v4',
    'M10 10v4',
    'M18 16v4',
  ],
  gavel: ['m14 4 6 6', 'm11 7 6 6', 'M4 20l8-8', 'M3 21h9'],
  award: ['M12 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12z', 'm8.5 13.5-1.5 8 5-3 5 3-1.5-8'],
  clipboard: ['M8 4h8v3H8z', 'M6 5.5H5v15h14v-15h-1', 'M9 12h6', 'M9 16h6'],
  mail: ['M3 5h18v14H3z', 'm3 6 9 7 9-7'],
  external: ['M14 4h6v6', 'M20 4 10 14', 'M18 14v6H4V6h6'],
};

// Later batches add icons without editing this file's table: registerIcons({ name: ['path', ...] }).
export function registerIcons(map) {
  Object.assign(PATHS, map);
}

export const iconNames = Object.keys(PATHS);

export function icon(name, { size = 24, label = null, className = '' } = {}) {
  const paths = PATHS[name] || PATHS.info;
  const el = svg('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: className,
    focusable: 'false',
    ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }),
  });
  for (const d of paths) el.append(svg('path', { d }));
  return el;
}

// The product mark is now the MAU Business College logo (see core/brand.js). Kept under the old name so every
// caller keeps working.
export function brandMark() {
  return brandLogo({ className: 'brand-logo', alt: '' });
}
