"use client";

import Link from "next/link";
import { SideChoice, WithMarkets, page } from "@/components/app";
import { Landscape } from "@/components/art";
import { ImpactScale, StatusBadge, marketStatus, useQuestion } from "@/components/ImpactCard";
import { Journey, firstMarket } from "@/components/journey";
import { countdown, signedPct, signedUsd, usd, utc } from "@/lib/format";
import { useChainNow, useImpact } from "@/lib/hooks";
import { marketMeta } from "@/lib/markets";
import type { MarketView } from "@/lib/reads";

// Built once, like the market banner. This crop keeps open sky behind the headline on the left.
const HOME_BANNER = (
  <div className="absolute inset-0 -z-10">
    <Landscape crop="0 180 1440 1000" align="xMidYMin" className="size-full" />
  </div>
);

/** The market that freezes first, set large: its decision, its prices and the gap between them. */
function Featured({ m }: { m: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const { data: impact } = useImpact(m);
  const question = useQuestion(m);
  const status = marketStatus(m, now);
  const open = status.key === "open";
  return (
    <article className="card overflow-hidden">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <StatusBadge market={m} now={now} />
            <span className="text-sm text-ink-2">{open ? "Freezes first" : meta.pathLabel}</span>
          </div>
          <h3 className="mt-6 flex flex-wrap items-baseline gap-x-3 text-[clamp(2.5rem,4.2vw,3.5rem)] leading-none">
            <Link href={`/markets/${m.id}`} className="hover:underline">
              {meta.symbol}
            </Link>
            <span className="font-sans text-base font-normal tracking-normal text-ink-2">{meta.company}</span>
          </h3>
          <p className="mt-4 max-w-[44ch] text-[clamp(1.0625rem,1.4vw,1.25rem)] leading-snug">{question}</p>
          <dl className="mt-8 grid grid-cols-2 gap-4 border-t border-line-soft pt-5 lg:mt-auto">
            <div>
              {/* A market can resolve before its freeze time, so a resolved one shows its outcome, not that time. */}
              <dt className="text-xs text-ink-2">
                {open ? "Trading freezes in" : m.state === 0 ? "Trading froze" : "Outcome"}
              </dt>
              <dd className="num mt-1 text-xl">
                {open && now !== undefined ? countdown(m.freezeTime - now) : m.state === 0 ? utc(m.freezeTime) : status.label}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Outcome decided by</dt>
              <dd className="mt-1 text-[15px] leading-snug">{meta.pathLabel}</dd>
            </div>
          </dl>
        </div>
        <div className="bg-alabaster p-3 sm:p-5 lg:p-6">
          <SideChoice market={m} impact={impact} open={open} />
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-sm text-ink-2">Gap between the two prices</span>
            <span className="num rounded-full bg-cyan px-2.5 py-0.5 text-sm font-medium text-ink">
              {impact ? `${signedUsd(impact.impactUsd)} · ${signedPct(impact.impactPct)}` : "—"}
            </span>
          </div>
          <div className="mt-3 px-1">
            {impact ? <ImpactScale impact={impact} /> : <div className="skeleton h-[92px]" />}
          </div>
        </div>
      </div>
    </article>
  );
}

/** Every other market as one scannable row: the question, both prices, the gap, and the two buys. */
function Row({ m }: { m: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const { data: impact } = useImpact(m);
  const open = marketStatus(m, now).key === "open";
  const cells: [string, string, string][] = [
    ["If YES", usd(impact?.yes.price), "bg-cobalt-tint [&_dt]:text-ink-2"],
    ["If NO", usd(impact?.no.price), "bg-alabaster [&_dt]:text-ink-2"],
    ["Gap", impact ? signedUsd(impact.impactUsd) : "—", "bg-cyan [&_dt]:text-ink"],
  ];
  return (
    <article className="card grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-8">
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-baseline gap-x-3 text-[1.75rem] leading-none">
          <Link href={`/markets/${m.id}`} className="hover:underline">
            {meta.symbol}
          </Link>
          <span className="font-sans text-sm font-normal tracking-normal text-ink-2">{meta.company}</span>
        </h3>
        <p className="mt-2.5 text-[15px] leading-snug">{meta.shortQuestion}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-2">
          <StatusBadge market={m} now={now} />
          {open && now !== undefined && (
            <span>
              <span className="num text-ink">{countdown(m.freezeTime - now)}</span> to freeze
            </span>
          )}
          <span>{meta.path === "attested" ? "Reported by the team" : "Automatic, from Chainlink"}</span>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-1.5">
        {cells.map(([label, value, tone]) => (
          <div key={label} className={`rounded-2xl px-3 py-2.5 ${tone}`}>
            <dt className="text-xs">{label}</dt>
            <dd className="num mt-1 truncate text-[15px] font-medium text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2 lg:w-40 lg:flex-col">
        {open && (
          <>
            <Link href={`/markets/${m.id}/trade?outcome=yes`} className="btn btn-sm btn-yes grow">
              Buy if YES
            </Link>
            <Link href={`/markets/${m.id}/trade?outcome=no`} className="btn btn-sm btn-ink grow">
              Buy if NO
            </Link>
          </>
        )}
        <Link href={`/markets/${m.id}`} className="btn btn-sm btn-outline grow">
          Market details
        </Link>
      </div>
    </article>
  );
}

function Home({ markets }: { markets: MarketView[] }) {
  const now = useChainNow();
  const featured = firstMarket(markets, now);
  const rest = markets.filter((m) => m.id !== featured.id);
  const openCount = markets.filter((m) => marketStatus(m, now).key === "open").length;
  return (
    <div className={`${page} pt-6`}>
      <section className="grain relative isolate overflow-hidden rounded-frame px-6 pb-36 pt-12 sm:px-10 sm:pb-40 sm:pt-16">
        {HOME_BANNER}
        <h1 className="display max-w-[17ch] text-[clamp(2.75rem,6vw,5rem)]">Choose an event. Take a side.</h1>
        <p className="mt-5 max-w-[50ch] text-[clamp(1rem,1.4vw,1.1875rem)] leading-relaxed">
          Each market prices a tokenized stock twice: once if the event happens and once if it does not. Buy on one
          side, and you hold the stock only in that case.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <span className="tag border-ink/25 bg-paper/75 text-ink backdrop-blur">
            <span className="pulse" aria-hidden />
            {openCount} {openCount === 1 ? "market" : "markets"} open
          </span>
          <Link href="/guide" className="tag border-ink/25 bg-paper/75 text-ink backdrop-blur hover:bg-paper">
            Read the tester guide
          </Link>
        </div>
      </section>

      <Journey markets={markets} className="relative z-10 mx-3 -mt-24 sm:mx-8" />

      <section aria-labelledby="markets-title" className="mt-16 sm:mt-20">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <h2 id="markets-title" className="text-[clamp(2rem,3.4vw,2.75rem)] leading-none">
            Markets
          </h2>
          <p className="max-w-[48ch] text-[15px] leading-relaxed text-ink-2">
            The gap between the YES and NO price is how much the event matters to the stock. Pools are small, so
            prices move with each trade.
          </p>
        </div>
        <div className="mt-6 space-y-3">
          <Featured m={featured} />
          {rest.map((m) => (
            <Row key={m.id} m={m} />
          ))}
        </div>
      </section>
    </div>
  );
}

export default function MarketsPage() {
  return <WithMarkets>{(markets) => <Home markets={markets} />}</WithMarkets>;
}
