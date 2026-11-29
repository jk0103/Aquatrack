import { Disclosure } from "@/app/components/kit";
import { FILMING_TIPS, SUPPORTED_STROKE } from "@/app/lib/videos";

// The camera position the analysis is built for, seen from above the lane: under water,
// to the side of the swimmer, the whole body inside the picture.
function SideViewDiagram() {
  return (
    <svg
      viewBox="0 0 320 150"
      role="img"
      aria-label="Seen from above: the camera is under water at the side of the lane, level with the swimmer, with the whole body in the picture"
      className="w-full max-w-sm rounded-xl bg-sky-50"
    >
      {/* lane lines */}
      {[22, 86].map((y) => (
        <line
          key={y}
          x1="0"
          x2="320"
          y1={y}
          y2={y}
          className="stroke-sky-600/50"
          strokeWidth="3"
          strokeDasharray="10 8"
        />
      ))}
      {/* what the camera sees */}
      <path d="M160 126 L62 30 L258 30 Z" className="fill-sky-600/15" />
      <path
        d="M160 126 L62 30 M160 126 L258 30"
        fill="none"
        className="stroke-sky-600"
        strokeWidth="1.5"
        strokeDasharray="4 5"
      />
      {/* the swimmer from above, swimming along the lane: arms, body, legs, head */}
      <g className="stroke-slate-700" strokeLinecap="round" fill="none">
        <path d="M118 54 L196 54" strokeWidth="13" />
        <path d="M118 54 L84 48" strokeWidth="5" />
        <path d="M128 60 L150 72" strokeWidth="5" />
        <path d="M196 51 L232 49 M196 57 L232 60" strokeWidth="5" />
      </g>
      <circle cx="106" cy="54" r="8" className="fill-slate-700" />
      {/* direction of travel */}
      <path
        d="M70 54 L52 54 M58 49 L52 54 L58 59"
        fill="none"
        className="stroke-slate-500"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* the camera */}
      <rect x="146" y="124" width="28" height="18" rx="5" className="fill-sky-700" />
      <circle cx="160" cy="122" r="5" className="fill-sky-700" />
    </svg>
  );
}

// Everything about filming, in one folded row. The limits statement stays with the tips.
export function FilmingGuide() {
  return (
    <Disclosure
      title="Filming a video that can be analyzed"
      hint="Under water, side view, whole body"
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-start">
        <SideViewDiagram />
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
          {FILMING_TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        How a video is filmed decides how much can be measured. Following these tips makes
        more measurable; it does not guarantee that every measurement will pass its checks.
        The measurements have only been checked on {SUPPORTED_STROKE.toLowerCase()}.
      </p>
    </Disclosure>
  );
}
