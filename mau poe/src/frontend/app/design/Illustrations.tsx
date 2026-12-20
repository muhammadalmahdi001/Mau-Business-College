/** Five spot illustrations for empty states and onboarding. Geometric, drawn in the brand palette, theme-aware through tokens. */
export type IllustrationName = "workshop" | "tools" | "measuring" | "portfolio" | "success";
export interface IllustrationProps {
  name: IllustrationName;
  size?: number;
  title?: string;
  className?: string;
}

const G = "var(--brand-700)";
const M = "var(--brand-100)";
const T = "var(--brand-50)";
const A = "var(--accent-300)";
const K = "var(--ink)";
const L = "var(--line)";

function Workshop() {
  return (
    <>
      <rect x={10} y={96} width={140} height={4} rx={2} fill={L} />
      <rect x={22} y={20} width={116} height={54} rx={8} fill={T} stroke={M} strokeWidth={2} />
      {[34, 46, 58, 70, 82, 94, 106, 118, 130].map((x) => (
        <circle key={x} cx={x} cy={28} r={1.2} fill={M} />
      ))}
      <g stroke={G} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M36 36v26" />
        <path d="M31 36h10" />
        <rect x={29} y={36} width={14} height={7} rx={1.5} fill={M} />
        <path d="M58 34l16 28" />
        <path d="M72 34 58 62" />
        <rect x={90} y={34} width={9} height={30} rx={2} fill="none" />
        <path d="M90 42h4M90 48h4M90 54h4" />
      </g>
      <rect x={110} y={34} width={18} height={28} rx={3} fill={A} />
      <path d="M115 44h8M115 50h8" stroke={K} strokeWidth={2} strokeLinecap="round" />
      <rect x={14} y={74} width={132} height={8} rx={3} fill={G} />
      <path d="M24 82v14M136 82v14" stroke={G} strokeWidth={5} strokeLinecap="round" />
      <path d="M30 74c0-8 5-11 11-11h20c6 0 11 3 11 11" fill={M} />
    </>
  );
}
function Tools() {
  return (
    <>
      <rect x={20} y={20} width={120} height={84} rx={12} fill={T} />
      <g strokeLinecap="round" strokeLinejoin="round">
        <path d="M40 92V40h12" fill="none" stroke={G} strokeWidth={4} />
        <path d="M40 92h44" stroke={G} strokeWidth={4} fill="none" />
        <path d="M40 78h8M40 66h8M40 54h8" stroke={G} strokeWidth={2.4} />
        <path d="M62 92 108 36" stroke={K} strokeWidth={5} fill="none" />
        <path d="M108 36l8-8 6 6-8 8z" fill={A} stroke={K} strokeWidth={2.4} />
        <path d="M62 92l-3 8 8-3z" fill={K} />
        <circle cx={104} cy={86} r={13} fill="none" stroke={G} strokeWidth={4} />
        <path d="M104 86v-6" stroke={A} strokeWidth={4} />
        <path d="M95 77l-4-4" stroke={G} strokeWidth={4} />
      </g>
    </>
  );
}
function Measuring() {
  return (
    <>
      <rect x={12} y={70} width={136} height={26} rx={4} fill={M} />
      <rect x={12} y={70} width={136} height={8} fill={T} />
      <path
        d="M28 70v-8M52 70v-8M76 70v-8M100 70v-8M124 70v-8"
        stroke={G}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <rect x={14} y={30} width={132} height={22} rx={4} fill={G} />
      <g strokeLinecap="round" stroke="#ffffff" strokeWidth={2}>
        {[26, 36, 46, 56, 66, 76, 86, 96, 106, 116, 126, 136].map((x, i) => (
          <path key={x} d={`M${x} 30v${i % 5 === 0 ? 11 : 6}`} />
        ))}
      </g>
      <path d="M96 30v22" stroke={A} strokeWidth={5} strokeLinecap="round" />
      <path d="M96 52v14" stroke={K} strokeWidth={2} strokeDasharray="3 4" strokeLinecap="round" />
      <circle cx={96} cy={68} r={3.2} fill={A} stroke={K} strokeWidth={1.6} />
    </>
  );
}
function Portfolio() {
  return (
    <>
      <rect x={30} y={22} width={72} height={86} rx={8} fill={T} stroke={M} strokeWidth={2} />
      <rect
        x={44}
        y={14}
        width={72}
        height={86}
        rx={8}
        fill="var(--surface)"
        stroke={G}
        strokeWidth={2.4}
      />
      <rect x={44} y={14} width={14} height={86} rx={6} fill={G} />
      <path d="M70 34h32M70 46h24M70 58h28" stroke={M} strokeWidth={4} strokeLinecap="round" />
      <g>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={72 + i * 9}
            y={92 - (6 + i * 4) - 0}
            width={5}
            height={6 + i * 4}
            rx={1.6}
            fill={i === 4 ? A : G}
            transform="translate(0 -4)"
          />
        ))}
      </g>
      <circle cx={116} cy={26} r={0} fill="none" />
    </>
  );
}
function Success() {
  return (
    <>
      <circle cx={80} cy={58} r={44} fill={T} />
      <circle cx={80} cy={58} r={32} fill={G} />
      <path
        d="m64 58 11 11 21-23"
        fill="none"
        stroke="#ffffff"
        strokeWidth={6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={30 + i * 8}
            y={110 - (4 + i * 3)}
            width={4}
            height={4 + i * 3}
            rx={1.4}
            fill={i === 4 ? A : M}
          />
        ))}
      </g>
      <path d="M122 28l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={A} />
      <circle cx={34} cy={34} r={3} fill={A} />
      <circle cx={130} cy={86} r={2.4} fill={M} />
    </>
  );
}
const ART: Record<IllustrationName, () => any> = {
  workshop: Workshop,
  tools: Tools,
  measuring: Measuring,
  portfolio: Portfolio,
  success: Success,
};

export function Illustration({ name, size = 160, title, className }: IllustrationProps) {
  const Art = ART[name];
  return (
    <svg
      className={className ? `poe-illo ${className}` : "poe-illo"}
      width={size}
      height={(size * 120) / 160}
      viewBox="0 0 160 120"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <Art />
    </svg>
  );
}
