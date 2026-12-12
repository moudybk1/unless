"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { BalancesCard, WithMarket } from "@/components/app";
import { ImpactCard, marketStatus } from "@/components/ImpactCard";
import { Journey } from "@/components/journey";
import { ActionGate, AmountField, Facts, Segmented, TxStatus } from "@/components/ui";
import { erc20Abi, routerAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { amount, parseAmount, signedPct, usd, utc } from "@/lib/format";
import { useBalances, useChainNow, useImpact, useMarkets, useTx } from "@/lib/hooks";
import { minOut, STOCK_DECIMALS, tradeCap, USDC_DECIMALS } from "@/lib/math";
import { quoteExactIn, type MarketView } from "@/lib/reads";

type Side = "buy" | "sell";
type Outcome = "yes" | "no";

function Trade({ market: m, first }: { market: MarketView; first: { side: Side; outcome: Outcome } }) {
  const client = usePublicClient() as PublicClient | undefined;
  const now = useChainNow();
  const { data: impact } = useImpact(m);
  const { data: bal } = useBalances(m);
  const tx = useTx();
  const [side, setSide] = useState(first.side);
  const [outcome, setOutcome] = useState(first.outcome);
  const { data: markets } = useMarkets();
  const [text, setText] = useState("");

  const buying = side === "buy";
  const onYes = outcome === "yes";
  const Y = onYes ? "YES" : "NO";
  const N = onYes ? "NO" : "YES";
  const sym = m.symbol;
  const inDec = buying ? USDC_DECIMALS : STOCK_DECIMALS;
  const outDec = buying ? STOCK_DECIMALS : USDC_DECIMALS;
  const inSym = buying ? "USDC" : sym;

  const pool = onYes ? m.yes : m.no;
  const state = impact && (onYes ? impact.yes : impact.no);
  const cap = state ? tradeCap(buying ? state.usdcReserve : state.stockReserve) : undefined;
  const balance = bal && (buying ? bal.usdc : bal.stock);
  const allowance = bal && (buying ? bal.allowance.usdcRouter : bal.allowance.stockRouter);
  const tradable = marketStatus(m, now).key === "open";

  const amountIn = parseAmount(text, inDec);
  const overCap = !!amountIn && cap !== undefined && amountIn > cap;
  const overBalance = !!amountIn && balance !== undefined && amountIn > balance;
  const fieldError =
    text.trim() !== "" && amountIn === null
      ? "Enter a number."
      : overCap
        ? `Above the cap of ${amount(cap, inDec, 4)} ${inSym} per trade (2% of the pool's reserve).`
        : overBalance
          ? `You have ${amount(balance, inDec, 4)} ${inSym}.`
          : null;

  const quote = useQuery({
    queryKey: ["quote", m.id, side, outcome, amountIn?.toString()],
    queryFn: () => quoteExactIn(client!, pool, buying ? pool.usdc : pool.stock, amountIn!),
    enabled: !!client && !!amountIn && amountIn > 0n && !overCap && tradable,
    refetchInterval: 12_000,
    retry: false,
  });
  const out = quote.data;
  const ready = !!amountIn && amountIn > 0n && !fieldError && out !== undefined && tradable && now !== undefined;
  const needsApproval = ready && allowance !== undefined && allowance < amountIn;

  // Price per share actually paid (or received), against the pool price.
  let perShare: number | null = null;
  if (amountIn && out) {
    const usdc = Number(buying ? amountIn : out) / 10 ** USDC_DECIMALS;
    const shares = Number(buying ? out : amountIn) / 10 ** STOCK_DECIMALS;
    perShare = shares > 0 ? usdc / shares : null;
  }
  // Above the pool price when buying, below it when selling.
  const impactPct = perShare && state ? perShare / state.price - 1 : null;

  async function submit() {
    if (!ready || !amountIn || out === undefined || now === undefined) return;
    if (needsApproval) {
      await tx.send(`Approve ${inSym}`, {
        address: buying ? m.usdc : m.stock,
        abi: erc20Abi,
        functionName: "approve",
        args: [deployment.router, amountIn],
      });
      return;
    }
    const ok = await tx.send(`${buying ? "Buy" : "Sell"} ${sym} if ${Y}`, {
      address: deployment.router,
      abi: routerAbi,
      functionName: buying ? "buyStockIf" : "sellStockIf",
      args: [BigInt(m.id), onYes, amountIn, minOut(out), BigInt(now + 600)],
    });
    if (ok) setText("");
  }

  const fmtOut = out !== undefined ? `≈ ${amount(out, outDec, buying ? 6 : 2)}` : "—";
  const fmtIn = amountIn ? amount(amountIn, inDec, buying ? 2 : 6) : "—";

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] lg:gap-4">
      <section className="card p-5 sm:p-7">
        <p className="eyebrow text-ink-2">Conditional trade</p>
        <h2 className="display mt-3 text-[2.25rem] sm:text-[2.75rem]">
          {buying ? "Buy" : "Sell"} {sym}
          <br />
          only if {Y}
        </h2>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Segmented
            label="Direction"
            value={side}
            onChange={setSide}
            options={[
              { value: "buy", label: "Buy stock" },
              { value: "sell", label: "Sell stock" },
            ]}
          />
          <Segmented
            label="Outcome"
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: "yes", label: "If YES", tone: "cobalt" },
              { value: "no", label: "If NO" },
            ]}
          />
        </div>

        {!tradable ? (
          <p className="mt-5 note p-4 text-sm leading-relaxed">
            {m.state === 0
              ? `Trading froze ${utc(m.freezeTime)}. Liquidity can still be removed, and redemption opens once the outcome is set.`
              : "This market is resolved. Redeem your tokens from the Portfolio page."}
          </p>
        ) : (
          <>
            <div className="mt-5">
              <AmountField
                label={buying ? "You spend" : "You sell"}
                symbol={inSym}
                value={text}
                onChange={setText}
                balance={balance}
                decimals={inDec}
                max={balance !== undefined && cap !== undefined ? (balance < cap ? balance : cap) : undefined}
                error={fieldError}
              />
            </div>

            <h3 className="eyebrow mt-6 text-ink-2">What you hold after the outcome</h3>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(
                [
                  [Y, fmtOut, buying ? sym : "USDC"],
                  [N, fmtIn, buying ? "USDC" : sym],
                ] as const
              ).map(([o, qty, unit]) => (
                <div
                  key={o}
                  className={`flex min-h-[8.5rem] flex-col rounded-panel p-4 ${
                    o === "YES" ? "on-cobalt bg-cobalt text-white" : "on-dark bg-obsidian text-alabaster"
                  }`}
                >
                  <span className="eyebrow opacity-80">If {o}</span>
                  <span className="mt-auto text-xs opacity-80">you redeem</span>
                  <span className="num mt-1 truncate text-[1.375rem] font-medium leading-none tracking-[-0.03em]">
                    {out === undefined ? "—" : qty}
                  </span>
                  <span className="mt-1 font-display text-sm font-semibold">{unit}</span>
                </div>
              ))}
            </div>

            {/* The receipt for this transaction and the price behind it, in one well. */}
            <div className="note mt-2 px-4 pb-1 pt-3.5">
              <p className="eyebrow text-ink-2">This transaction</p>
              <Facts
                rows={[
                  [`You receive ${buying ? sym : "USDC"}-${Y}`, <span key="a" className="num">{fmtOut}</span>],
                  [`You receive ${buying ? "USDC" : sym}-${N}`, <span key="b" className="num">{fmtIn}</span>],
                  [`${Y} pool price`, <span key="p" className="num">{usd(state?.price)}</span>],
                  [
                    buying ? "You pay per share" : "You receive per share",
                    <span key="s" className="num">
                      {usd(perShare)}
                      {impactPct !== null && (
                        <span className="block text-xs text-ink-2">{signedPct(impactPct)} incl. 0.15% fee</span>
                      )}
                    </span>,
                  ],
                  [
                    "Minimum received (1% tolerance)",
                    <span key="c" className="num">
                      {out !== undefined ? amount(minOut(out), outDec, buying ? 6 : 2) : "—"}
                    </span>,
                  ],
                ]}
              />
            </div>
            {quote.isError && (
              <p className="error mt-3 text-sm" role="alert">
                The quote could not be read. The pool may not have enough liquidity for this size.
              </p>
            )}

            <div className="mt-6">
              <ActionGate>
                <button
                  className={`btn w-full !min-h-[52px] ${needsApproval ? "btn-primary" : onYes ? "btn-yes" : "btn-ink"}`}
                  disabled={!ready || tx.busy}
                  onClick={submit}
                >
                  {tx.busy
                    ? "Working…"
                    : needsApproval
                      ? `Approve ${inSym} (step 1 of 2)`
                      : `${buying ? "Buy" : "Sell"} ${sym} if ${Y}`}
                </button>
              </ActionGate>
              <TxStatus state={tx.state} />
            </div>
          </>
        )}

        <p className="mt-7 border-t border-line-soft pt-5 text-sm leading-relaxed text-ink-2">
          {buying
            ? onYes
              ? "If the event does not happen, you can redeem your USDC. If it does, you bought at the YES market price."
              : "If the event happens, you can redeem your USDC. If it does not, you bought at the NO market price."
            : `You keep ${sym}-${N}. If ${N} is the outcome you redeem it for your ${sym}; if ${Y} is, you redeem the USDC-${Y} you received.`}{" "}
          Pools are small, so prices move with each trade. This is not financial advice.
        </p>
      </section>

      <div className="space-y-3 lg:space-y-4">
        {markets && <Journey markets={markets} layout="stack" before={3} />}
        <ImpactCard market={m} heading={false} />
        <BalancesCard market={m} />
      </div>
    </div>
  );
}

export default function TradePage() {
  // The home page and the overview link straight to one side: ?outcome=no, ?side=sell. The form is
  // keyed on the query, so a link to the other side from this page resets it too.
  const query = useSearchParams();
  const first = {
    side: query.get("side") === "sell" ? "sell" : "buy",
    outcome: query.get("outcome") === "no" ? "no" : "yes",
  } as const;
  return <WithMarket>{(market) => <Trade key={query.toString()} market={market} first={first} />}</WithMarket>;
}
