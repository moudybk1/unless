"use client";

import Link from "next/link";
import { countdown, signedPct, signedUsd, usd, utc } from "@/lib/format";
import { useChainNow, useImpact, useResolver } from "@/lib/hooks";
import { marketMeta, STATE_LABEL } from "@/lib/markets";
import type { Impact, MarketView } from "@/lib/reads";

/** "Open" until the freeze, then "Frozen" until a resolver sets the outcome. */
export function marketStatus(m: MarketView, now: number | undefined) {
  if (m.state !== 0) return { key: ["open", "yes", "no", "void"][m.state], label: STATE_LABEL[m.state] };
  if (now !== undefined && now >= m.freezeTime) return { key: "frozen", label: "Frozen" };
  return { key: "open", label: "Open" };
}

export function StatusBadge({ market, now }: { market: MarketView; now: number | undefined }) {
  const s = marketStatus(market, now);
  const tone: Record<string, string> = {
    open: "border-cyan text-ink",
    frozen: "border-line text-ink-2",
    yes: "border-cobalt text-cobalt",
    no: "border-ink text-ink",
    void: "border-line text-ink-2",
  };
  return (
    <span className={`badge ${tone[s.key]}`}>
      {s.key === "open" && <span className="pulse" aria-hidden />}
      {s.label}
    </span>
  );
}

export function useQuestion(market: MarketView | undefined): string {
  const { data } = useResolver(market?.resolverKind === "price" ? market : undefined);
  if (!market) return "";
  const meta = marketMeta(market.id)!;
  const threshold =
    data?.kind === "price"
      ? usd(Number(data.threshold) / 10 ** data.feedDecimals, 0)
      : undefined;
  return meta.question(threshold);
}

function niceStep(rough: number) {
  const pow = 10 ** Math.floor(Math.log10(rough));
  const n = rough / pow;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
}

function Marker({ left, label, color, flip }: { left: number; label: string; color: string; flip: boolean }) {
  return (
    <div className="marker absolute top-0 h-[46px]" style={{ left: `${left}%`, transitionProperty: "left" }}>
      <div className={`absolute bottom-0 h-[26px] w-px ${color}`} />
      <div
        className={`absolute top-0 flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold tracking-wide text-ink ${
          flip ? "right-0 flex-row-reverse pr-1.5" : "left-0 pl-1.5"
        }`}
      >
        <span className={`inline-block size-2 ${color}`} aria-hidden />
        {label}
      </div>
    </div>
  );
}

/**
 * The causal gap drawn as a measured distance: two price markers on one scale,
 * with a cyan span between them. Uses the 15-minute averages, like the impact figure.
 */
export function ImpactScale({ impact }: { impact: Impact }) {
  const yes = impact.yes.avg;
  const no = impact.no.avg;
  const values = [yes, no, ...(impact.ref ? [impact.ref] : [])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.45, ((hi + lo) / 2) * 0.012);
  const d0 = lo - pad;
  const d1 = hi + pad;
  const pct = (v: number) => ((v - d0) / (d1 - d0)) * 100;
  const step = niceStep((d1 - d0) / 5);
  const minor = step / 5;
  const ticks: { v: number; major: boolean }[] = [];
  for (let v = Math.ceil(d0 / minor) * minor; v <= d1 + 1e-9; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    ticks.push({ v, major });
  }
  const dp = step < 1 ? 2 : 0;
  const yesRight = yes >= no;
  const spanLeft = pct(Math.min(yes, no));
  const spanWidth = Math.abs(pct(yes) - pct(no));

  return (
    <div
      className="@container relative h-[92px] select-none"
      role="img"
      aria-label={`Price scale. If NO ${usd(no)}, if YES ${usd(yes)}, gap ${signedUsd(impact.impactUsd)}.`}
    >
      <Marker left={pct(no)} label="NO" color="bg-ink" flip={yesRight} />
      <Marker left={pct(yes)} label="YES" color="bg-cobalt" flip={!yesRight} />
      {/* axis */}
      <div className="absolute inset-x-0 top-[46px] h-px bg-steel" />
      <div
        className="span-bar absolute top-[44px] h-[5px] bg-cyan"
        style={{ left: `${spanLeft}%`, width: `${spanWidth}%`, transitionProperty: "left, width" }}
      />
      {ticks.map(({ v, major }) => (
        <div key={v.toFixed(4)} className="absolute top-[46px]" style={{ left: `${pct(v)}%` }}>
          <div className={`w-px bg-steel ${major ? "h-[10px]" : "h-[5px]"}`} />
          {major && pct(v) >= 4 && pct(v) <= 96 && (
            // On a narrow card only every second label is shown, so they never run together.
            <div
              className={`num absolute top-[14px] -translate-x-1/2 text-[11px] text-ink-2 ${
                Math.round(v / step) % 2 ? "hidden @lg:block" : ""
              }`}
            >
              {usd(v, dp)}
            </div>
          )}
        </div>
      ))}
      {impact.ref != null && (
        <div
          className="absolute top-[80px] -translate-x-1/2 text-center"
          style={{ left: `${pct(impact.ref)}%` }}
          title={`Chainlink reference price ${usd(impact.ref)}`}
        >
          <svg width="9" height="6" viewBox="0 0 9 6" className="mx-auto" aria-hidden>
            <path d="M4.5 0 9 6H0z" fill="var(--color-ink-2)" />
          </svg>
        </div>
      )}
    </div>
  );
}

/**
 * One outcome's figure as a flat colour cell: Cobalt for YES, Obsidian for NO, Cyan for the gap.
 * With `href` the cell is also the way in: it opens the trade form on that side.
 */
function Readout({
  label,
  value,
  sub,
  tone,
  href,
  cta,
  className = "",
}: {
  label: string;
  value: string;
  sub: string;
  tone: string;
  href?: string;
  cta?: React.ReactNode;
  className?: string;
}) {
  const body = (
    <>
      <div className="eyebrow opacity-80">{label}</div>
      <div className="num mt-3 truncate text-[clamp(1.375rem,2.4vw,2.25rem)] font-medium leading-none tracking-[-0.04em] @lg:mt-5">
        {value}
      </div>
      <div className="num mt-2 text-[11px] opacity-75">{sub}</div>
      {cta && (
        <div className="mt-auto flex items-center justify-between gap-2 pt-5 text-sm font-medium">
          {cta}
          <svg
            width="14"
            height="10"
            viewBox="0 0 14 10"
            fill="none"
            aria-hidden
            className="shrink-0 transition-transform duration-200 group-hover:translate-x-1"
          >
            <path d="M0 5h12M8.5 1l4 4-4 4" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </div>
      )}
    </>
  );
  const cls = `flex min-w-0 flex-col rounded-panel p-3.5 @lg:p-5 ${tone} ${className}`;
  return href ? (
    <Link href={href} className={`group transition-colors duration-200 ${cls}`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function ImpactCard({
  market,
  href,
  heading = true,
  trade,
}: {
  market: MarketView;
  href?: string;
  /** False on pages that already show the ticker and the question. */
  heading?: boolean;
  /** While the market is open, the YES and NO cells open the trade form on their side. */
  trade?: boolean;
}) {
  const meta = marketMeta(market.id)!;
  const now = useChainNow();
  const { data: impact, isError, refetch } = useImpact(market);
  const question = useQuestion(market);
  const status = marketStatus(market, now);
  const buy = trade && status.key === "open";
  const side = (o: "yes" | "no") =>
    buy
      ? {
          href: `/markets/${market.id}/trade?outcome=${o}`,
          cta: (
            <span>
              Buy<span className="hidden @md:inline"> {meta.symbol}</span> if {o.toUpperCase()}
            </span>
          ),
        }
      : {};

  return (
    <article className="card @container overflow-hidden text-ink">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0">
          {heading ? (
            <>
              <h3 className="text-[1.75rem] leading-none tracking-[-0.03em]">
                {href ? (
                  <Link href={href} className="hover:underline">
                    {meta.symbol}
                  </Link>
                ) : (
                  meta.symbol
                )}
                <span className="ml-2 font-sans text-sm font-normal text-ink-2">{meta.company}</span>
              </h3>
              <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-ink">{question}</p>
            </>
          ) : (
            <h2 className="eyebrow pt-1 text-ink-2">{buy ? "Choose your side" : "Causal impact card"}</h2>
          )}
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge market={market} now={now} />
          {heading && status.key === "open" && now !== undefined && (
            <span className="num text-sm text-ink" title={`Trading freezes ${utc(market.freezeTime)}`}>
              {countdown(market.freezeTime - now)}
              <span className="ml-1.5 font-sans text-xs text-ink-2">to freeze</span>
            </span>
          )}
        </div>
      </header>

      <div className="px-5 pb-5 pt-6 sm:px-6">
        {isError ? (
          <div className="note p-4 text-sm">
            <p>Pool prices could not be read from the chain.</p>
            <button className="btn btn-sm btn-outline mt-3" onClick={() => refetch()}>
              Try again
            </button>
          </div>
        ) : !impact ? (
          <div className="space-y-5" aria-busy="true" aria-label="Reading prices from the chain">
            <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className={`skeleton h-[104px] !rounded-panel ${i === 2 ? "col-span-2 @lg:col-span-1" : ""}`} />
              ))}
            </div>
            <div className="skeleton h-[92px]" />
          </div>
        ) : (
          <>
            {/* Two outcomes side by side and the gap under them on a narrow card; three across from 32rem. */}
            <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3">
              <Readout
                label="If YES"
                value={usd(impact.yes.price)}
                sub={`15-min avg ${usd(impact.yes.avg)}`}
                tone={`on-cobalt bg-cobalt text-white ${buy ? "hover:bg-cobalt-ink" : ""}`}
                {...side("yes")}
              />
              <Readout
                label="If NO"
                value={usd(impact.no.price)}
                sub={`15-min avg ${usd(impact.no.avg)}`}
                tone={`on-dark bg-obsidian text-alabaster ${buy ? "hover:bg-obsidian-2" : ""}`}
                {...side("no")}
              />
              <Readout
                label="Gap"
                value={signedUsd(impact.impactUsd)}
                sub={`${signedPct(impact.impactPct)} of reference`}
                tone="bg-cyan text-ink"
                className="col-span-2 @lg:col-span-1"
              />
            </div>
            <div className="mt-7">
              <ImpactScale impact={impact} />
            </div>
            {impact.yes.liquidity === 0n && impact.no.liquidity === 0n && (
              <p className="mt-2 text-xs text-ink-2">
                Both pools are empty, so these are the last prices they held, not prices you can trade at.
              </p>
            )}
            {Math.abs(impact.impactUsd) < 0.005 && (
              <p className="mt-2 text-xs text-ink-2">
                {Math.abs(impact.yes.price - impact.no.price) < 0.005
                  ? "Both pools price the stock the same right now, so the gap is zero."
                  : "The gap is measured on the 15-minute averages, which have not moved yet."}
              </p>
            )}
          </>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line-soft px-5 py-3.5 text-xs text-ink-2 sm:px-6">
        <span className="flex items-center gap-2">
          <span className="pulse" aria-hidden />
          Read from the chain
          {impact && <span className="num">· block {impact.block.toLocaleString("en-US")}</span>}
        </span>
        <span className="num">
          {impact?.ref != null ? `Chainlink reference ${usd(impact.ref)}` : "Chainlink reference —"}
        </span>
      </footer>
    </article>
  );
}
