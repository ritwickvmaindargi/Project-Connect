/** Cohort logo (Ritwick chose "Circle of people", 21 Dec 2026): a C made from a ring of dots, the leading dot in amber. */
const DOTS: [number, number, number][] = [
  [48.9, 17.9, 6.2], [53.9, 30.1, 4.6], [51.1, 43, 4.6], [41.3, 51.9, 4.6], [28.2, 53.7, 4.6],
  [16.4, 47.6, 4.6], [10.3, 35.8, 4.6], [12.1, 22.7, 4.6], [21, 12.9, 4.6],
];

export function LogoMark({ size = 28, color = "currentColor", accent = "var(--color-accent-500, #f59e0b)", className }: { size?: number; color?: string; accent?: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={className}>
      {DOTS.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r} fill={i === 0 ? accent : color} />)}
    </svg>
  );
}
