// Fireworks and glints for the hero wall of the seasons that celebrate
// (newYear, canadaDay, independenceDay). Static SVG; only the glints twinkle
// (seasons.css).

/** A firework, 200 across around its middle: rays from the centre, dotted trails, a spark at each end */
const burst = (rays: number, tilt: number) => {
  let inner = "", trail = "";
  const tips: [number, number][] = [];
  for (let i = 0; i < rays; i++) {
    const a = ((i / rays) * 360 + tilt) * (Math.PI / 180);
    const long = i % 2 === 0;
    const pt = (r: number) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
    inner += `M${pt(long ? 12 : 16)}L${pt(long ? 46 : 36)}`;
    trail += `M${pt(long ? 54 : 44)}L${pt(long ? 84 : 64)}`;
    tips.push([(long ? 92 : 71) * Math.cos(a), (long ? 92 : 71) * Math.sin(a)]);
  }
  return { inner, trail, tips };
};

/** A season's fireworks in its colours: `id` keeps its definitions apart, `tilt` turns the big ones, `glow` is how strong the light around them is */
export const fireworks = <Tone extends string>(id: string, tilt: number, glow: number, tones: Record<Tone, { ray: string; tip: string }>) => {
  const big = burst(20, tilt), little = burst(12, 15);
  return ({ tone, small, className }: { tone: Tone; small?: boolean; className: string }) => {
    const { ray, tip } = tones[tone];
    const shape = small ? little : big;
    return (
      <svg viewBox="-100 -100 200 200" className={`absolute ${className}`} aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`${id}-glow-${tone}`}>
            <stop offset="0" stopColor={ray} stopOpacity={glow} />
            <stop offset="1" stopColor={ray} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r="74" fill={`url(#${id}-glow-${tone})`} />
        <g stroke={ray} strokeLinecap="round" fill="none">
          <path d={shape.inner} strokeWidth="2.4" />
          <path d={shape.trail} strokeWidth="3.6" strokeDasharray="0.1 7.4" strokeOpacity="0.85" />
        </g>
        <g fill={tip}>
          {shape.tips.map(([x, y], i) => <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={i % 2 ? 2.2 : 3.2} />)}
          <circle r="4.5" />
        </g>
      </svg>
    );
  };
};

/** A four-pointed glint; it twinkles, each at its own `delay` */
export const Glint = ({ className, delay = 0, color }: { className: string; delay?: number; color: string }) => (
  <svg viewBox="-12 -12 24 24" className={`absolute season-twinkle ${className}`} style={{ animationDelay: `${delay}s` }} aria-hidden="true" focusable="false">
    <path d="M0 -12Q1.3 -1.3 12 0Q1.3 1.3 0 12Q-1.3 1.3 -12 0Q-1.3 -1.3 0 -12Z" fill={color} />
  </svg>
);
