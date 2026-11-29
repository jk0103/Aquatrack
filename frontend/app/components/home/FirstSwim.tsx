import Link from "next/link";

import { ChevronIcon } from "@/app/components/icons";
import { SUPPORTED_STROKE } from "@/app/lib/videos";

// A new account: the three things that happen, drawn as a lane with three marks.
export function HowItWorks() {
  const steps = ["Film a length", "Upload it", "See what to work on"];
  return (
    <ol className="relative grid grid-cols-3 gap-2 text-center" aria-label="How it works">
      <span
        aria-hidden="true"
        className="absolute top-5 right-[16.6%] left-[16.6%] border-t-2 border-dashed border-sky-200/40"
      />
      {steps.map((step, i) => (
        <li key={step} className="relative flex flex-col items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white font-[family-name:var(--font-display)] text-lg font-semibold text-[#075985]">
            {i + 1}
          </span>
          <span className="text-sm leading-tight font-medium text-sky-50">{step}</span>
        </li>
      ))}
    </ol>
  );
}

// How to film the first clip, as a picture: the pool from the side, the swimmer near the
// surface, the camera under water beside them. The same guidance the upload page gives
// (lib/videos FILMING_TIPS), in three short labels.
export function FilmingGuide() {
  const tips = [
    { title: "Under water, from the side", note: "Camera level, beside the lane" },
    { title: "Whole body in the picture", note: "Head to feet, no zoom" },
    { title: "Six or more strokes", note: "About 8 to 15 seconds" },
  ];
  return (
    <Link
      href="/analyze"
      className="aq-card aq-lift group flex h-full flex-col p-4 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:p-5"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-semibold text-slate-900">Filming your first swim</span>
          <span className="mt-0.5 block text-xs text-slate-500">{SUPPORTED_STROKE} is what the analysis measures today</span>
        </span>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 transition group-hover:bg-sky-700 group-hover:text-white dark:bg-sky-500/15">
          <ChevronIcon className="h-5 w-5" />
        </span>
      </span>

      <svg
        aria-hidden="true"
        viewBox="0 0 560 150"
        className="my-4 w-full rounded-xl"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="fg-water" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#0e8fc4" />
            <stop offset="100%" stopColor="#0a4a7c" />
          </linearGradient>
        </defs>
        <rect width="560" height="150" fill="url(#fg-water)" />
        {/* the surface */}
        <path d="M0 30 Q 35 24 70 30 T 140 30 T 210 30 T 280 30 T 350 30 T 420 30 T 490 30 T 560 30" fill="none" stroke="#bae6fd" strokeOpacity="0.7" strokeWidth="2" />
        {/* what the camera sees */}
        <path d="M118 108 L 470 34 L 470 132 Z" fill="#e0f2fe" fillOpacity="0.14" />
        <path d="M118 108 L 470 34 M118 108 L 470 132" stroke="#e0f2fe" strokeOpacity="0.5" strokeDasharray="5 6" strokeWidth="1.5" fill="none" />
        {/* the swimmer, just under the surface: head, body line, reaching and pulling arm */}
        <g stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none">
          <path d="M300 52 L 400 58" />
          <path d="M400 58 L 446 66" strokeWidth="5" />
          <path d="M300 52 L 248 50" strokeWidth="5" />
          <path d="M312 54 L 330 80 L 352 88" strokeWidth="5" />
        </g>
        <circle cx="290" cy="50" r="9" fill="#fff" />
        {/* the camera */}
        <rect x="84" y="96" width="34" height="24" rx="5" fill="#fff" />
        <circle cx="106" cy="108" r="6" fill="#0a4a7c" />
        <path d="M0 141 H 560" stroke="#bae6fd" strokeOpacity="0.35" strokeDasharray="10 8" strokeWidth="3" />
      </svg>

      <span className="mt-auto grid gap-3 sm:grid-cols-3">
        {tips.map((t, i) => (
          <span key={t.title} className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-700 text-xs font-semibold text-white">
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm leading-tight font-semibold text-slate-900">{t.title}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{t.note}</span>
            </span>
          </span>
        ))}
      </span>
    </Link>
  );
}
