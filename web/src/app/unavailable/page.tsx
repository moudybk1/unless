import type { Metadata } from "next";
import { Landscape } from "@/components/art";
import { Logo } from "@/components/ui";

export const metadata: Metadata = { title: "Not available in your region" };

/** Served with status 451 by middleware.ts to visitors whose country header is US. */
export default function Unavailable() {
  return (
    <main className="flex min-h-dvh p-2.5">
      <div className="on-dark grain relative isolate flex flex-1 flex-col overflow-hidden rounded-frame px-6 py-8 text-alabaster sm:px-14 sm:py-12">
        <div className="absolute inset-0 -z-10">
          <Landscape tone="dusk" crop="0 250 1440 800" align="xMidYMid" className="size-full" />
        </div>
        <Logo tone="dark" />
        <div className="my-auto max-w-[40rem] py-16">
          <p className="eyebrow text-alabaster/80">Not available here</p>
          <h1 className="display mt-5 text-[clamp(2.75rem,6vw,5rem)]">Unless is not available in your region.</h1>
          <p className="mt-6 max-w-[46ch] text-[clamp(1rem,1.3vw,1.125rem)] leading-relaxed text-alabaster/90">
            Stock tokens are available only to people in eligible regions outside the US, so the trading pages
            are closed to visitors from the United States.
          </p>
        </div>
      </div>
    </main>
  );
}
