import { Logo } from "@/app/components/Logo";

const steps = ["Upload a swim video", "See what to work on", "Follow your stroke over time"];

// A dashed pool lane line across the deep panel.
function LaneLine({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 border-t-[3px] border-dashed border-sky-300/25 ${className}`}
    />
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 bg-surface">
      <aside className="relative hidden w-[44%] overflow-hidden bg-[linear-gradient(135deg,#062a4d_0%,#0a4a7c_55%,#0b6aa6_100%)] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <LaneLine className="top-28" />
        <LaneLine className="bottom-28" />
        <Logo />
        <div className="max-w-md">
          <h2 className="text-5xl leading-tight font-semibold">See your stroke.</h2>
          <ol className="mt-8 space-y-4">
            {steps.map((text, i) => (
              <li key={text} className="flex items-center gap-4 text-lg text-sky-50">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 font-[family-name:var(--font-display)] text-lg font-semibold ring-1 ring-white/30">
                  {i + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
        </div>
        <p className="text-sm text-sky-100/80">A free student project</p>
      </aside>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-8">
        <Logo className="mb-8 text-sky-800 lg:hidden" />
        <div className="aq-enter w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
