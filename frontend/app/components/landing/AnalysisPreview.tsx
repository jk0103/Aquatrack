// A picture of the analysis screen, drawn for the landing page: a frame of a public
// underwater clip (public/images/hero/CREDITS.md) with tracked joints drawn on it, beside the
// panels a result has. It is an illustration, not a result: it carries no measured values,
// and the caption under it says so.

const joints = {
  hand: [142, 168],
  elbow: [212, 172],
  shoulder: [282, 170],
  head: [258, 158],
  hip: [405, 206],
  knee: [522, 206],
  ankle: [655, 182],
  knee2: [548, 228],
  ankle2: [622, 258],
} as const;

function line(a: keyof typeof joints, b: keyof typeof joints) {
  const [x1, y1] = joints[a];
  const [x2, y2] = joints[b];
  return `M${x1} ${y1} L${x2} ${y2}`;
}

export function AnalysisPreview() {
  return (
    <figure className="m-0">
      <div className="overflow-hidden rounded-2xl bg-[#0b1d33] shadow-[0_30px_60px_-30px_rgb(0_0_0/0.6)] ring-1 ring-white/15">
        {/* Window bar */}
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
          <span className="ml-3 truncate rounded-full bg-white/10 px-3 py-0.5 text-[11px] text-sky-100/70">
            Your swim · Freestyle · Under water
          </span>
        </div>

        <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_11rem] sm:p-4">
          {/* The frame with its tracked joints */}
          <div className="relative overflow-hidden rounded-xl">
            <svg
              viewBox="140 60 560 260"
              className="block w-full"
              role="img"
              aria-label="A swimmer under water with tracked joints drawn on the frame"
            >
              <image
                href="/images/hero/underwater-reach.jpg"
                x="0"
                y="0"
                width="800"
                height="333"
              />
              <rect
                x="0"
                y="0"
                width="800"
                height="333"
                fill="rgb(4 30 58 / 0.18)"
              />
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path
                  className="aq-draw"
                  style={{ ["--len" as string]: 420 }}
                  d={`${line("hand", "elbow")} ${line("elbow", "shoulder")} ${line("shoulder", "hip")} ${line("hip", "knee")} ${line("knee", "ankle")}`}
                  stroke="#fff"
                  strokeWidth="3.5"
                />
                <path
                  d={`${line("hip", "knee2")} ${line("knee2", "ankle2")}`}
                  stroke="#fff"
                  strokeWidth="2.5"
                  strokeDasharray="6 6"
                  opacity="0.7"
                />
                {/* the angle at the shoulder */}
                <path
                  d="M258 171 A 24 24 0 0 1 300 182"
                  stroke="#fbbf24"
                  strokeWidth="3"
                />
              </g>
              {Object.entries(joints).map(([name, [x, y]], i) => (
                <circle
                  key={name}
                  cx={x}
                  cy={y}
                  r={name === "head" ? 6 : 5}
                  fill={name.endsWith("2") ? "rgb(255 255 255 / 0.55)" : "#fff"}
                  stroke="#0369a1"
                  strokeWidth="2"
                  className="aq-joint"
                  style={{ animationDelay: `${i * 0.15}s` }}
                />
              ))}
            </svg>
            <span className="absolute top-2 left-2 rounded-full bg-[#062a4d]/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
              Cycle 2 · reach
            </span>
            <span className="absolute right-2 bottom-2 rounded-full bg-amber-300 px-2.5 py-1 text-[11px] font-semibold text-[#3b2600]">
              Where it shows
            </span>
          </div>

          {/* The panels beside it, as on a result page */}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-1">
            {[
              { label: "Stroke rate", chip: "Measured" },
              { label: "Left–right balance", chip: "Measured" },
              { label: "Main focus", chip: "1 of 3" },
            ].map((p) => (
              <div
                key={p.label}
                className="rounded-xl bg-white/[0.07] p-2.5 ring-1 ring-white/10"
              >
                <span className="block truncate text-[11px] font-semibold text-white">
                  {p.label}
                </span>
                <span className="mt-1 inline-block rounded-full bg-sky-400/20 px-2 py-0.5 text-[10px] font-medium text-sky-100">
                  {p.chip}
                </span>
                <span className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <span className="bar-fill block h-full w-3/4 rounded-full bg-gradient-to-r from-sky-400 to-cyan-300" />
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Frames along the swim */}
        <div className="flex gap-2 px-3 pb-3 sm:px-4 sm:pb-4">
          {["10% 50%", "35% 50%", "60% 50%", "85% 50%"].map((pos, i) => (
            <span
              key={pos}
              className={`h-10 flex-1 rounded-lg bg-cover ring-2 ${i === 1 ? "ring-amber-300" : "ring-transparent"}`}
              style={{
                backgroundImage: "url(/images/hero/underwater-pull.jpg)",
                backgroundPosition: pos,
              }}
            />
          ))}
        </div>
      </div>
      <figcaption className="mt-3 text-xs text-sky-100/70">
        An illustration of the result screen. Yours shows the numbers measured
        in your own video.
      </figcaption>
    </figure>
  );
}
