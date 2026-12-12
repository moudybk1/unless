"use client";

import Link from "next/link";
import { SKY_BANNER, SideChoice, WithMarkets, page } from "@/components/app";
import { StatusBadge, marketStatus, useQuestion } from "@/components/ImpactCard";
import { Journey } from "@/components/journey";
import { countdown, signedPct, signedUsd, utc } from "@/lib/format";
import { useChainNow, useImpact } from "@/lib/hooks";
import { marketMeta } from "@/lib/markets";
import type { MarketView } from "@/lib/reads";

/**
 * One market as a card: its state and clock, the question, the two sides and the gap. Every card has
 * the same shape so the three read as one row; the ticker's link covers the card, the sides sit above it.
 */
function MarketCard({ m }: { m: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const { data: impact } = useImpact(m);
  const question = useQuestion(m);
  const open = marketStatus(m, now).key === "open";
  return (
    <article className="card relative flex flex-col p-2.5 transition-colors duration-200 hover:border-ink/15">
      <div className="flex flex-1 flex-col px-3 pb-5 pt-3 sm:px-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <StatusBadge market={m} now={now} />
          {open && now !== undefined ? (
            <span className="text-[13px] text-ink-2">
              <span className="num text-ink">{countdown(m.freezeTime - now)}</span> to freeze
            </span>
          ) : (
            m.state === 0 && (
              <span className="text-[13px] text-ink-2">
                Froze <span className="num">{utc(m.freezeTime)}</span>
              </span>
            )
          )}
        </div>
        <h3 className="mt-6 flex flex-wrap items-baseline gap-x-2.5 text-[2rem] leading-none">
          <Link
            href={`/markets/${m.id}`}
            className="after:absolute after:inset-0 after:rounded-tile hover:underline"
          >
            {meta.symbol}
          </Link>
          <span className="font-sans text-sm font-normal tracking-normal text-ink-2">{meta.company}</span>
        </h3>
        <p className="mt-3 text-[15px] leading-snug">{question}</p>
        <p className="mt-auto pt-4 text-[13px] text-ink-2">
          {meta.path === "attested" ? "Reported by the team" : "Resolves automatically from Chainlink"}
        </p>
      </div>
      <div className="relative z-10">
        <SideChoice market={m} impact={impact} open={open} compact />
      </div>
      <div className="flex items-center justify-between gap-3 px-3 pb-1.5 pt-3 sm:px-3.5">
        <span className="min-w-0 text-[13px] leading-snug text-ink-2">Gap between the prices</span>
        <span className="num shrink-0 whitespace-nowrap rounded-full bg-cyan px-2.5 py-0.5 text-[13px] font-medium text-ink">
          {impact ? `${signedUsd(impact.impactUsd)} · ${signedPct(impact.impactPct)}` : "—"}
        </span>
      </div>
    </article>
  );
}

function Home({ markets }: { markets: MarketView[] }) {
  const now = useChainNow();
  const openCount = markets.filter((m) => marketStatus(m, now).key === "open").length;
  return (
    <div className={`${page} pt-6`}>
      <section className="grain relative isolate overflow-hidden rounded-frame px-5 pb-28 pt-8 sm:px-10 sm:pt-10">
        {SKY_BANNER}
        <h1 className="display text-[2.125rem] sm:text-[3.5rem]">
          <span className="block lg:inline">Choose an event.</span> Take a side.
        </h1>
        <p className="mt-4 max-w-[64ch] text-[15px] leading-relaxed sm:text-[17px]">
          Each market prices a tokenized stock twice: once if the event happens and once if it does not. Buy on one
          side, and you hold the stock only in that case.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <span className="tag border-ink/25 bg-paper/75 text-ink backdrop-blur">
            <span className="pulse" aria-hidden />
            {openCount} {openCount === 1 ? "market" : "markets"} open
          </span>
          <Link href="/guide" className="tag border-ink/25 bg-paper/75 text-ink backdrop-blur hover:bg-paper">
            Tester guide
          </Link>
        </div>
      </section>

      <Journey markets={markets} className="relative z-10 mx-3 -mt-20 sm:mx-8" />

      <section aria-labelledby="markets-title" className="mt-12 sm:mt-14">
        <div className="flex flex-wrap items-baseline justify-between gap-x-10 gap-y-2">
          <h2 id="markets-title" className="text-[1.75rem] leading-none">
            Markets
          </h2>
          <p className="max-w-[62ch] text-sm leading-relaxed text-ink-2">
            The gap between the YES and NO price is how much the event matters to the stock. Pools are small, so
            prices move with each trade.
          </p>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2 lg:grid-cols-3 lg:gap-4">
          {markets.map((m) => (
            <MarketCard key={m.id} m={m} />
          ))}
        </div>
      </section>
    </div>
  );
}

export default function MarketsPage() {
  return <WithMarkets>{(markets) => <Home markets={markets} />}</WithMarkets>;
}
