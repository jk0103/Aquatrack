// A small line of one measurement over a group's swims, oldest on the left. Every swim
// keeps its slot: a swim without a value is a gap and the line is never carried across it.
// `minSpan` keeps the scale at least as wide as what the measurement can tell apart, so
// measurement noise is not drawn as a slope. Decorative: the card states the numbers.
export function Sparkline({
  values,
  minSpan = 0,
  active = false,
}: {
  values: (number | null)[];
  minSpan?: number;
  active?: boolean;
}) {
  const w = 100;
  const h = 32;
  const pad = 5;
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const mid = (hi + lo) / 2;
  const span = Math.max(hi - lo, minSpan, Math.abs(mid) * 0.08, 1e-6) * 1.2;
  const x = (i: number) =>
    values.length === 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (values.length - 1);
  const y = (v: number) => pad + (h - 2 * pad) * (0.5 - (v - mid) / span);
  const runs: string[] = [];
  let run: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (run.length > 1) runs.push(run.join(" "));
      run = [];
    } else run.push(`${run.length ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
  });
  if (run.length > 1) runs.push(run.join(" "));
  return (
    <span aria-hidden="true" className="relative block h-8 w-full">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full overflow-visible"
      >
        {runs.map((d) => (
          <path
            key={d}
            d={d}
            fill="none"
            vectorEffect="non-scaling-stroke"
            className={active ? "stroke-sky-600" : "stroke-slate-400"}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {values.map((v, i) =>
        v === null ? null : (
          <span
            key={i}
            className={`absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
              i === values.length - 1 || values[i + 1] === null || values[i - 1] === null || i === 0
                ? active
                  ? "bg-sky-700"
                  : "bg-slate-500"
                : "hidden"
            }`}
            style={{ left: `${x(i)}%`, top: `${(y(v) / h) * 100}%` }}
          />
        ),
      )}
    </span>
  );
}
