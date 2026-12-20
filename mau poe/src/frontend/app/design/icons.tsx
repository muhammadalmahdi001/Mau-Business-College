/**
 * Custom 24-px line icon set. One grid, one stroke weight (1.75), round caps and joins.
 * Each icon is a list of SVG elements in the form of path data strings (d) or small shape tuples.
 */
type Shape =
  | string
  | ["circle", number, number, number]
  | ["rect", number, number, number, number, number?]
  | ["line", number, number, number, number];

const ICONS = {
  home: [
    "M3.5 11 12 4l8.5 7",
    "M5.5 9.8V19a1 1 0 0 0 1 1H10v-5.2a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8V20h3.5a1 1 0 0 0 1-1V9.8",
  ],
  folder: [
    "M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z",
  ],
  camera: [
    "M4.5 8h2.6l1.4-2h7l1.4 2h2.6a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z",
    ["circle", 12, 13, 3.4],
  ],
  "chart-bars": ["M5 20V14", "M10 20V9", "M15 20v-7", "M20 20V5"],
  flag: ["M6 20.5V4.5", "M6 5h11.5l-2.2 3.8 2.2 3.7H6"],
  feedback: [
    "M4.5 6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H11l-4 3.5v-3.5H6.5a2 2 0 0 1-2-2z",
    "M8.5 8.5h7",
    "M8.5 12h4",
  ],
  briefcase: [
    ["rect", 3.5, 7.5, 17, 12, 2],
    "M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5",
    "M3.5 12.5h17",
    "M10.5 12.5v1.5h3v-1.5",
  ],
  user: [["circle", 12, 8.5, 3.6], "M4.8 20c.5-3.6 3.5-5.7 7.2-5.7s6.7 2.1 7.2 5.7"],
  users: [
    ["circle", 9, 8.5, 3.2],
    "M2.8 19.5c.4-3.2 3-5 6.2-5s5.8 1.8 6.2 5",
    "M15.2 5.6a3.2 3.2 0 0 1 0 5.8",
    "M17.5 14.6c2.1.6 3.4 2.2 3.7 4.9",
  ],
  search: [["circle", 10.8, 10.8, 6.3], "m20 20-4.7-4.7"],
  bell: ["M6.3 16.5V11a5.7 5.7 0 0 1 11.4 0v5.5l1.6 2H4.7z", "M10 20.5a2.2 2.2 0 0 0 4 0"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  check: ["m5 12.5 4.6 4.6L19 7.5"],
  "check-circle": [["circle", 12, 12, 8.5], "m8.2 12.3 2.7 2.7 5-5.4"],
  clock: [["circle", 12, 12, 8.5], "M12 7.5V12l3 2"],
  alert: [["circle", 12, 12, 8.5], "M12 7.8v5", "M12 16.2v.1"],
  warning: ["M12 4.2 21 19.5H3z", "M12 10v4.2", "M12 17.1v.1"],
  info: [["circle", 12, 12, 8.5], "M12 11v5.2", "M12 7.9v.1"],
  x: ["m6 6 12 12", "m18 6-12 12"],
  "chevron-down": ["m6 9.5 6 6 6-6"],
  "chevron-up": ["m6 14.5 6-6 6 6"],
  "chevron-left": ["m14.5 6-6 6 6 6"],
  "chevron-right": ["m9.5 6 6 6-6 6"],
  "arrow-left": ["M19.5 12h-15", "m10.5 6-6 6 6 6"],
  "arrow-right": ["M4.5 12h15", "m13.5 6 6 6-6 6"],
  download: ["M12 4.5v11", "m7.5 11.5 4.5 4.5 4.5-4.5", "M5 19.5h14"],
  upload: ["M12 15.5v-11", "m7.5 9 4.5-4.5L16.5 9", "M5 19.5h14"],
  pencil: [
    "M4.5 19.5l.9-4 9.8-9.8a1.8 1.8 0 0 1 2.5 0l.6.6a1.8 1.8 0 0 1 0 2.5l-9.8 9.8z",
    "m13.8 7 3.2 3.2",
  ],
  trash: [
    "M4.5 7h15",
    "M9.5 7V5.2a.7.7 0 0 1 .7-.7h3.6a.7.7 0 0 1 .7.7V7",
    "M6.5 7l.8 11.8a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7",
    "M10.2 10.8v5.4",
    "M13.8 10.8v5.4",
  ],
  file: [
    "M6.5 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z",
    "M13.5 3.5V8H18",
    "M8.5 13h7",
    "M8.5 16.5h5",
  ],
  image: [["rect", 3.5, 4.5, 17, 15, 2], ["circle", 9, 10, 1.6], "m20.5 16-4.8-4.8L7 19.5"],
  video: [["rect", 3.5, 6, 12.5, 12, 2], "m16 10.5 4.5-2.7v8.4L16 13.5"],
  mic: [["rect", 9, 3.5, 6, 11, 3], "M5.5 11.5a6.5 6.5 0 0 0 13 0", "M12 18v2.5", "M9 20.5h6"],
  link: [
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1",
    "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  ],
  lock: [["rect", 5, 10.5, 14, 10, 2], "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5", "M12 14.5v2.5"],
  shield: [
    "M12 3.5 19.5 6v5.6c0 4.4-3 7.7-7.5 9-4.5-1.3-7.5-4.6-7.5-9V6z",
    "m8.8 12 2.4 2.4 4-4.4",
  ],
  calendar: [["rect", 3.5, 5, 17, 15, 2], "M3.5 10h17", "M8 3.5V7", "M16 3.5V7"],
  filter: ["M4 6h16", "M7 12h10", "M10 18h4"],
  sort: ["M8 5v14", "m4.5 15.5 3.5 3.5 3.5-3.5", "M16 19V5", "m12.5 8.5 3.5-3.5 3.5 3.5"],
  "more-horizontal": [
    ["circle", 5.5, 12, 1.1],
    ["circle", 12, 12, 1.1],
    ["circle", 18.5, 12, 1.1],
  ],
  "more-vertical": [
    ["circle", 12, 5.5, 1.1],
    ["circle", 12, 12, 1.1],
    ["circle", 12, 18.5, 1.1],
  ],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  settings: [
    "M4 7h9",
    "M17 7h3",
    ["circle", 15, 7, 2],
    "M4 17h3",
    "M11 17h9",
    ["circle", 9, 17, 2],
  ],
  globe: [
    ["circle", 12, 12, 8.5],
    "M3.8 12h16.4",
    "M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5s1.2-6.1 3.6-8.5z",
  ],
  sun: [
    ["circle", 12, 12, 3.8],
    "M12 3.5v2",
    "M12 18.5v2",
    "M3.5 12h2",
    "M18.5 12h2",
    "m6 6 1.4 1.4",
    "m16.6 16.6 1.4 1.4",
    "m6 18 1.4-1.4",
    "m16.6 7.4 1.4-1.4",
  ],
  moon: ["M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z"],
  eye: ["M2.8 12S6 6 12 6s9.2 6 9.2 6-3.2 6-9.2 6S2.8 12 2.8 12z", ["circle", 12, 12, 2.8]],
  refresh: [
    "M19.5 12a7.5 7.5 0 0 1-13 5",
    "M4.5 12a7.5 7.5 0 0 1 13-5",
    "M18.5 3.8V7.5h-3.7",
    "M5.5 20.2V16.5h3.7",
  ],
  "wifi-off": [
    "m3.5 3.5 17 17",
    "M8.6 8.9A12 12 0 0 0 3 12.4",
    "M12 6.5c3.5 0 6.4 1.4 8.5 3.5",
    "M7.5 14.2a7 7 0 0 1 3-1.7",
    "M14.5 13a7 7 0 0 1 2 1.2",
    "M12 18.4v.1",
  ],
  "cloud-upload": [
    "M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.7 8.6a4.95 4.95 0 0 1-.7 9.9",
    "M12 20v-7",
    "m9 15.5 3-3 3 3",
  ],
  "document-check": [
    "M6.5 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z",
    "M13.5 3.5V8H18",
    "m9 14 2.2 2.2 3.8-4.2",
  ],
  "clipboard-check": [
    ["rect", 5, 5, 14, 15.5, 2],
    "M9 5V4.2A.7.7 0 0 1 9.7 3.5h4.6a.7.7 0 0 1 .7.7V5",
    "M9 4.5h6",
    "m9 13.2 2.3 2.3 4-4.4",
  ],
  message: [
    "M4.5 6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5V16h0a1 1 0 0 1-1-1z",
  ],
  send: ["m20.5 3.5-17 7.2 6.6 2.7 2.7 6.6z", "m10.1 13.4 4.6-4.6"],
  "help-circle": [
    ["circle", 12, 12, 8.5],
    "M9.6 9.7a2.5 2.5 0 0 1 4.9.6c0 1.7-2.5 2.2-2.5 3.7",
    "M12 16.9v.1",
  ],
  logout: [
    "M10 4.5H6.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5H10",
    "M15.5 8 20 12l-4.5 4",
    "M9.5 12H20",
  ],
  sign: [
    "M4 20h6",
    "M13.5 5.5l5 5",
    "M5.5 17.5l.8-3.6 8.4-8.4a1.8 1.8 0 0 1 2.5 0l1.2 1.2a1.8 1.8 0 0 1 0 2.5l-8.4 8.4z",
    "M13 20h7",
  ],
  target: [
    ["circle", 12, 12, 8.5],
    ["circle", 12, 12, 4.5],
    ["circle", 12, 12, 0.6],
  ],
  layers: [
    "m12 3.8 8.5 4.4-8.5 4.4-8.5-4.4z",
    "m3.5 12.4 8.5 4.4 8.5-4.4",
    "m3.5 16.4 8.5 4.4 8.5-4.4",
  ],
  ruler: [["rect", 2.8, 8, 18.4, 8, 1.5], "M7 8v3", "M10.5 8v4.5", "M14 8v3", "M17.5 8v4.5"],
  wrench: [
    "M14.7 6.3a4 4 0 0 0 4.9 4.9L9.7 21.1a2.3 2.3 0 0 1-3.3-3.3z",
    "M14.7 6.3 17 4l3 3-2.3 2.3",
  ],
  tools: [
    "m4.5 19.5 7-7",
    "M14.5 4.5a3.6 3.6 0 0 0-3.2 5l-6.3 6.3a1.8 1.8 0 0 0 2.5 2.5l6.3-6.3a3.6 3.6 0 0 0 5-3.2l-2.2 2.2-2.2-.6-.6-2.2z",
  ],
  sliders: [
    "M4 7h8",
    "M16 7h4",
    "M4 17h4",
    "M12 17h8",
    "M4 12h2",
    "M10 12h10",
    "M12 5v4h4V5z",
    "M8 15v4h4v-4z",
    "M6 10v4h4v-4z",
  ],
  star: ["m12 4 2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.6 9z"],
  copy: [
    ["rect", 8.5, 8.5, 11, 11, 2],
    "M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2",
  ],
  external: [
    "M13.5 4.5h6v6",
    "M19.5 4.5 11 13",
    "M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4",
  ],
  play: ["M8 5.5v13l10.5-6.5z"],
  pause: ["M8.5 5.5v13", "M15.5 5.5v13"],
  history: ["M4.5 12a7.5 7.5 0 1 0 2.4-5.5", "M4.5 4.5v3.7h3.7", "M12 8v4.2l2.8 1.6"],
  award: [
    ["circle", 12, 9.5, 5.5],
    "m8.8 14.2-1.3 6.3 4.5-2.4 4.5 2.4-1.3-6.3",
    "m9.8 9.6 1.5 1.5 3-3.2",
  ],
  grid: [
    ["rect", 4, 4, 6.5, 6.5, 1.5],
    ["rect", 13.5, 4, 6.5, 6.5, 1.5],
    ["rect", 4, 13.5, 6.5, 6.5, 1.5],
    ["rect", 13.5, 13.5, 6.5, 6.5, 1.5],
  ],
  list: ["M9 6.5h11", "M9 12h11", "M9 17.5h11", "M4.2 6.5h.1", "M4.2 12h.1", "M4.2 17.5h.1"],
  mail: [["rect", 3.5, 5.5, 17, 13, 2], "m4 7 8 6 8-6"],
  phone: [["rect", 7, 3, 10, 18, 2.2], "M11 18h2"],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export interface IconProps {
  name: IconName;
  /** Pixel size; default 20. */
  size?: number;
  /** Accessible name. Omit for decorative icons (they are hidden from screen readers). */
  title?: string;
  className?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, title, className, strokeWidth = 1.75 }: IconProps) {
  const shapes = (ICONS as Record<string, readonly Shape[]>)[name] ?? [];
  return (
    <svg
      className={className ? `poe-icon ${className}` : "poe-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      {shapes.map((s, i) => {
        if (typeof s === "string") return <path key={i} d={s} />;
        if (s[0] === "circle") return <circle key={i} cx={s[1]} cy={s[2]} r={s[3]} />;
        if (s[0] === "rect")
          return <rect key={i} x={s[1]} y={s[2]} width={s[3]} height={s[4]} rx={s[5] ?? 0} />;
        return <line key={i} x1={s[1]} y1={s[2]} x2={s[3]} y2={s[4]} />;
      })}
    </svg>
  );
}
