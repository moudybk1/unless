// The landing page's painted landscape, drawn in the brand palette: a pale sky over a valley whose
// hills rise toward both edges, with a field of small flowers in the foreground. Drawn on the
// server from a fixed seed, so every visit sees the same picture.

const W = 1440;
const H = 1800;

/** mulberry32: a small seeded random generator. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ridge = { base: number; lift: number; seed: number; rough?: number };

/** Height of a ridge at x: lowest in the middle of the valley, rising toward both edges. */
const ridgeY = (x: number, { base, lift, seed, rough = 1 }: Ridge) =>
  base -
  lift * Math.abs((x - W / 2) / (W / 2)) ** 1.7 +
  rough * (22 * Math.sin(x / 173 + seed * 2) + 14 * Math.sin(x / 61 + seed) + 6 * Math.sin(x / 19 + seed * 3));

function ridgePath(r: Ridge) {
  let d = `M-60 ${H + 80}`;
  for (let x = -60; x <= W + 60; x += 16) d += `L${x} ${ridgeY(x, r).toFixed(1)}`;
  return `${d}L${W + 60} ${H + 80}Z`;
}

/** Flowers scattered below a ridge, larger toward the viewer. */
function field(r: Ridge, count: number, seed: number, colors: string[]) {
  const rnd = random(seed);
  return Array.from({ length: count }, () => {
    const x = rnd() * (W + 40) - 20;
    const top = ridgeY(x, r) + 6;
    const y = top + rnd() ** 1.25 * (H - top);
    const depth = (y - 700) / (H - 700);
    return {
      x,
      y,
      r: 1 + depth * (2 + rnd() * 6),
      fill: colors[Math.floor(rnd() * colors.length)],
      o: 0.55 + rnd() * 0.45,
    };
  });
}

const TONES = {
  day: {
    sky: ["#AFC4FF", "#C9D8FF", "#E1E9FF", "#F4F7FA", "#DDF6FB"],
    glow: "#9BE6F4",
    clouds: "#FFFFFF",
    hills: [
      ["#B8CBFA", "#C9D8FF"],
      ["#7EA2FF", "#9DB8FF"],
      ["#4A7BFF", "#1D5BFF"],
      ["#1D5BFF", "#1238B8"],
    ],
    flowers: ["#00B8D9", "#9BE6F4", "#F4F7FA", "#C9D8FF", "#9BE6F4"],
    stars: 0,
  },
  dusk: {
    sky: ["#0B1220", "#111C31", "#1238B8", "#1D5BFF", "#7EA2FF"],
    glow: "#00B8D9",
    clouds: "#7EA2FF",
    hills: [
      ["#1647D9", "#1238B8"],
      ["#1238B8", "#0F2A80"],
      ["#111C31", "#0B1220"],
      ["#0B1220", "#05080F"],
    ],
    flowers: ["#00B8D9", "#9BE6F4", "#F4F7FA", "#7EA2FF"],
    stars: 90,
  },
} as const;

const RIDGES: Ridge[] = [
  { base: 770, lift: 150, seed: 1, rough: 1.7 },
  { base: 880, lift: 360, seed: 2, rough: 1.3 },
  { base: 1010, lift: 430, seed: 3 },
  { base: 1190, lift: 430, seed: 4 },
];

/**
 * `crop` picks the part of the 1440 × 1800 picture to show: the hero shows it from the top,
 * the closing card shows the horizon band.
 */
export function Landscape({
  tone = "day",
  crop = `0 0 ${W} ${H}`,
  align = "xMidYMin",
  className = "",
}: {
  tone?: keyof typeof TONES;
  crop?: string;
  align?: string;
  className?: string;
}) {
  const t = TONES[tone];
  const id = `ls-${tone}`;
  const near = field(RIDGES[2], 420, 7, [...t.flowers]);
  const front = field(RIDGES[3], 640, 11, [...t.flowers]);
  const rnd = random(23);
  const stars = Array.from({ length: t.stars }, () => ({ x: rnd() * W, y: 380 + rnd() * 420, r: 0.6 + rnd() * 1.4 }));
  return (
    <svg viewBox={crop} preserveAspectRatio={`${align} slice`} className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2={H} gradientUnits="userSpaceOnUse">
          {t.sky.map((c, i) => (
            <stop key={c} offset={[0, 0.18, 0.32, 0.4, 0.46][i]} stopColor={c} />
          ))}
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="720" cy="820" r="760" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={t.glow} stopOpacity="0.8" />
          <stop offset="0.45" stopColor={t.glow} stopOpacity="0.28" />
          <stop offset="1" stopColor={t.glow} stopOpacity="0" />
        </radialGradient>
        {t.hills.map(([a, b], i) => (
          <linearGradient key={i} id={`${id}-h${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={a} />
            <stop offset="1" stopColor={b} />
          </linearGradient>
        ))}
        {/* Roughens every edge a little, so the hills read as brushwork rather than vector curves. */}
        <filter id={`${id}-paint`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.011 0.035" numOctaves="3" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="16" />
        </filter>
        <filter id={`${id}-soft`}>
          <feGaussianBlur stdDeviation="22" />
        </filter>
      </defs>

      <rect width={W} height={H} fill={`url(#${id}-sky)`} />
      {stars.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#F4F7FA" opacity="0.7" />
      ))}
      <rect width={W} height={H} fill={`url(#${id}-glow)`} />
      <g fill={t.clouds} opacity={tone === "day" ? 0.6 : 0.25} filter={`url(#${id}-soft)`}>
        <ellipse cx="260" cy="250" rx="270" ry="34" />
        <ellipse cx="1170" cy="190" rx="300" ry="40" />
        <ellipse cx="930" cy="430" rx="220" ry="22" />
        <ellipse cx="190" cy="540" rx="200" ry="20" />
        <ellipse cx="1290" cy="610" rx="160" ry="16" />
      </g>

      <g filter={`url(#${id}-paint)`}>
        <path d={ridgePath(RIDGES[0])} fill={`url(#${id}-h0)`} opacity="0.9" />
        <path d={ridgePath(RIDGES[1])} fill={`url(#${id}-h1)`} />
        <path d={ridgePath(RIDGES[2])} fill={`url(#${id}-h2)`} />
        {near.map((f, i) => (
          <circle key={i} cx={f.x} cy={f.y} r={f.r} fill={f.fill} opacity={f.o} />
        ))}
        <path d={ridgePath(RIDGES[3])} fill={`url(#${id}-h3)`} />
        {front.map((f, i) => (
          <circle key={i} cx={f.x} cy={f.y} r={f.r} fill={f.fill} opacity={f.o} />
        ))}
      </g>
    </svg>
  );
}
