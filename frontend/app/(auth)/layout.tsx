import { HeroPanel } from "@/app/components/kit";
import { Logo } from "@/app/components/Logo";

const steps = ["Upload a swim video", "See what to work on", "Follow your stroke over time"];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 bg-surface">
      <aside className="hidden w-[44%] lg:flex">
        {/* The swimmer has the upper half; the words sit below, where the water is darkest. */}
        <HeroPanel
          as="div"
          image="freestyle"
          side="right"
          position="52% 28%"
          className="flex flex-1 flex-col justify-between rounded-none! p-12 shadow-none!"
        >
          {/* The same photograph again, clear of the side fade, in the upper part only. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-[1] bg-cover opacity-95 [mask-image:linear-gradient(180deg,#000_0%,#000_48%,transparent_70%)]"
            style={{ backgroundImage: "url(/images/hero/freestyle.jpg)", backgroundPosition: "52% 28%" }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-[1] bg-[linear-gradient(180deg,rgb(4_30_58/0.7)_0%,rgb(6_60_110/0.4)_20%,rgb(6_60_110/0.42)_44%,rgb(4_30_58/0.92)_66%,rgb(4_30_58/0.97)_100%)]"
          />
          <Logo />
          <div className="max-w-md">
            <h2 className="text-5xl leading-tight font-semibold">See your stroke.</h2>
            <ol className="mt-7 space-y-3.5">
              {steps.map((text, i) => (
                <li key={text} className="flex items-center gap-4 text-lg text-sky-50">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 font-[family-name:var(--font-display)] text-lg font-semibold ring-1 ring-white/30">
                    {i + 1}
                  </span>
                  {text}
                </li>
              ))}
            </ol>
            <p className="mt-10 text-sm text-sky-100/80">A free student project</p>
          </div>
        </HeroPanel>
      </aside>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-8">
        <Logo className="mb-8 text-sky-800 lg:hidden" />
        <div className="aq-enter w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
