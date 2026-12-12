"use client";

import { useState } from "react";
import { encodeAbiParameters, formatUnits } from "viem";
import { useConnection } from "wagmi";
import { BalancesCard, WithMarket } from "@/components/app";
import { ImpactCard, marketStatus } from "@/components/ImpactCard";
import { ActionGate, AmountField, Facts, TxStatus } from "@/components/ui";
import { erc20Abi, positionManagerAbi, routerAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { amount, parseAmount, usd } from "@/lib/format";
import { useBalances, useChainNow, useImpact, usePositions, useTx } from "@/lib/hooks";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { MarketView, Position } from "@/lib/reads";

// v4-periphery Actions: DECREASE_LIQUIDITY = 0x01, TAKE_PAIR = 0x11.
const REMOVE_ACTIONS = "0x0111" as const;

function Liquidity({ market: m }: { market: MarketView }) {
  const now = useChainNow();
  const { address } = useConnection();
  const { data: impact } = useImpact(m);
  const { data: bal } = useBalances(m);
  const { data: positions, isError: positionsFailed } = usePositions(m, impact);
  const tx = useTx();
  const [usdcText, setUsdcText] = useState("");
  const [stockText, setStockText] = useState("");

  const tradable = marketStatus(m, now).key === "open";
  const mid = impact ? (impact.yes.price + impact.no.price) / 2 : undefined;
  const usdcIn = parseAmount(usdcText, USDC_DECIMALS);
  const stockIn = parseAmount(stockText, STOCK_DECIMALS);

  // Typing one side fills the other at the midpoint of the two pool prices; clearing it clears both.
  const onUsdc = (t: string) => {
    setUsdcText(t);
    const v = parseAmount(t, USDC_DECIMALS);
    if (!v) setStockText("");
    else if (mid) setStockText((Number(formatUnits(v, USDC_DECIMALS)) / mid).toFixed(6));
  };
  const onStock = (t: string) => {
    setStockText(t);
    const v = parseAmount(t, STOCK_DECIMALS);
    if (!v) setUsdcText("");
    else if (mid) setUsdcText((Number(formatUnits(v, STOCK_DECIMALS)) * mid).toFixed(2));
  };

  const err = (text: string, v: bigint | null, have: bigint | undefined, dec: number, sym: string) =>
    text.trim() !== "" && v === null
      ? "Enter a number."
      : v && have !== undefined && v > have
        ? `You have ${amount(have, dec, 4)} ${sym}.`
        : null;
  const usdcErr = err(usdcText, usdcIn, bal?.usdc, USDC_DECIMALS, "USDC");
  const stockErr = err(stockText, stockIn, bal?.stock, STOCK_DECIMALS, m.symbol);
  const ready = !!usdcIn && usdcIn > 0n && !!stockIn && stockIn > 0n && !usdcErr && !stockErr && tradable && !!impact;
  const approveUsdc = ready && bal && bal.allowance.usdcRouter < usdcIn;
  const approveStock = ready && bal && !approveUsdc && bal.allowance.stockRouter < stockIn;

  async function submit() {
    if (!ready || !usdcIn || !stockIn || !impact) return;
    if (approveUsdc || approveStock) {
      await tx.send(`Approve ${approveUsdc ? "USDC" : m.symbol}`, {
        address: approveUsdc ? m.usdc : m.stock,
        abi: erc20Abi,
        functionName: "approve",
        args: [deployment.router, approveUsdc ? usdcIn : stockIn],
      });
      return;
    }
    const ok = await tx.send("Add liquidity to both pools", {
      address: deployment.router,
      abi: routerAbi,
      functionName: "seedDualLiquidity",
      // The pool prices shown on this page, as ticks: the router reverts if either pool has moved
      // more than 1% (100 ticks) from them by the time the transaction is mined.
      args: [BigInt(m.id), stockIn, usdcIn, impact.yes.tick, impact.no.tick, 100],
    });
    if (ok) {
      setUsdcText("");
      setStockText("");
    }
  }

  /** Removes the whole position, or with `feesOnly` decreases it by 0, which collects its fees (Uniswap v4). */
  async function withdraw(p: Position, feesOnly = false) {
    if (!address || now === undefined) return;
    const pool = p.isYes ? m.yes : m.no;
    // 1% tolerance on what the position returns.
    const min = (v: bigint) => (feesOnly ? 0n : (v * 99n) / 100n);
    const [min0, min1] = pool.stockIs0
      ? [min(p.stockAmount), min(p.usdcAmount)]
      : [min(p.usdcAmount), min(p.stockAmount)];
    const decrease = encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
      [p.tokenId, feesOnly ? 0n : p.liquidity, min0, min1, "0x"],
    );
    const takePair = encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "address" }],
      [pool.key.currency0, pool.key.currency1, address],
    );
    const unlockData = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [REMOVE_ACTIONS, [decrease, takePair]]);
    await tx.send(`${feesOnly ? "Collect fees from" : "Remove liquidity from"} the ${p.isYes ? "YES" : "NO"} pool`, {
      address: deployment.positionManager,
      abi: positionManagerAbi,
      functionName: "modifyLiquidities",
      args: [unlockData, BigInt(now + 600)],
    });
  }

  const open = positions?.filter((p) => p.liquidity > 0n) ?? [];
  const step = approveUsdc ? "Approve USDC (step 1 of 3)" : approveStock ? `Approve ${m.symbol} (step 2 of 3)` : "Add liquidity to both pools";

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid items-start gap-3 lg:gap-4 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
        <section className="card p-5 sm:p-7">
          <p className="eyebrow text-ink-2">Liquidity</p>
          <h2 className="display mt-3 text-[2.25rem] sm:text-[2.75rem]">
            Add liquidity
            <br />
            to both pools
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            The router splits your {m.symbol} and USDC and places full-range liquidity in the YES pool
            and the NO pool. You own both positions. Conditional tokens the pools do not take come back
            to your wallet. Liquidity providers hold both sides but still carry trading risk.
          </p>
          {!tradable ? (
            <p className="mt-5 note p-4 text-sm leading-relaxed">
              New liquidity is closed because trading has frozen or the market is resolved. Existing
              positions can still be removed below.
            </p>
          ) : (
            <>
              <div className="mt-6 space-y-4">
                <AmountField label="USDC" symbol="USDC" value={usdcText} onChange={onUsdc} balance={bal?.usdc} decimals={USDC_DECIMALS} error={usdcErr} />
                <AmountField label={<span className="normal-case">{m.symbol}</span>} symbol={m.symbol} value={stockText} onChange={onStock} balance={bal?.stock} decimals={STOCK_DECIMALS} error={stockErr} />
              </div>
              {mid !== undefined && (
                <p className="mt-2 text-xs leading-relaxed text-ink-2">
                  Each amount fills the other at the midpoint of the two pool prices, <span className="num">{usd(mid)}</span>.
                </p>
              )}
              <div className="note mt-5 px-4 pb-1 pt-3.5">
                <p className="eyebrow text-ink-2">Pools</p>
                <Facts
                  rows={[
                    ["YES pool price", <span key="y" className="num">{usd(impact?.yes.price)}</span>],
                    ["NO pool price", <span key="n" className="num">{usd(impact?.no.price)}</span>],
                    ["Pool fee, all to liquidity providers", <span key="f" className="num">0.15%</span>],
                  ]}
                />
              </div>
              <div className="mt-6">
                <ActionGate>
                  <button className="btn btn-primary w-full !min-h-[52px]" disabled={!ready || tx.busy} onClick={submit}>
                    {tx.busy ? "Working…" : step}
                  </button>
                </ActionGate>
              </div>
            </>
          )}
          <TxStatus state={tx.state} />
        </section>
        <div className="space-y-3 lg:space-y-4">
          <ImpactCard market={m} heading={false} />
          <BalancesCard market={m} />
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="grid gap-x-12 gap-y-2 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-baseline">
          <h2 className="text-[1.375rem] leading-tight">Your positions</h2>
          <p className="max-w-[72ch] text-sm leading-relaxed text-ink-2">
            Collecting sends a position's fees to your wallet and leaves the position in place. Removing it returns its conditional tokens and the fees it earned. After the
            outcome, redeem the winning side from the Portfolio page. Removal stays open after the freeze.
          </p>
        </div>
        {!address ? (
          <p className="note mx-5 mb-5 px-4 py-3.5 text-sm text-ink-2 sm:mx-6 sm:mb-6">Connect a wallet to see your positions.</p>
        ) : open.length === 0 ? (
          <p className="note mx-5 mb-5 px-4 py-3.5 text-sm text-ink-2 sm:mx-6 sm:mb-6">
            {positions
              ? "No open positions in this market from this wallet."
              : positionsFailed
                ? "Positions could not be read from the chain. Reload the page to try again."
                : "Reading positions from the chain…"}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-y border-line-soft text-left font-mono text-[11px] uppercase tracking-[0.12em] text-ink-2">
                  <th className="px-5 py-3 font-medium sm:px-6">Pool</th>
                  <th className="px-3 py-3 text-right font-medium">{m.symbol} side</th>
                  <th className="px-3 py-3 text-right font-medium">USDC side</th>
                  <th className="px-3 py-3 text-right font-medium">Fees earned</th>
                  <th className="px-5 py-2.5 sm:px-6" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {open.map((p) => {
                  const side = p.isYes ? "YES" : "NO";
                  return (
                    <tr key={p.tokenId.toString()}>
                      <td className="px-5 py-3 sm:px-6">
                        <span className="font-display font-semibold">{side} pool</span>
                        <span className="num ml-2 text-xs text-ink-2">#{p.tokenId.toString()}</span>
                      </td>
                      <td className="num px-3 py-3 text-right">
                        {amount(p.stockAmount, STOCK_DECIMALS, 6)} {m.symbol}-{side}
                      </td>
                      <td className="num px-3 py-3 text-right">
                        {amount(p.usdcAmount, USDC_DECIMALS, 2)} USDC-{side}
                      </td>
                      <td className="num px-3 py-3 text-right">
                        {amount(p.stockFees, STOCK_DECIMALS, 6)} + {amount(p.usdcFees, USDC_DECIMALS, 4)}
                      </td>
                      <td className="px-5 py-3 text-right sm:px-6">
                        <div className="flex justify-end gap-2">
                          <button
                            className="btn btn-sm btn-outline"
                            disabled={tx.busy || (p.stockFees === 0n && p.usdcFees === 0n)}
                            onClick={() => withdraw(p, true)}
                          >
                            Collect fees
                          </button>
                          <button className="btn btn-sm btn-outline" disabled={tx.busy} onClick={() => withdraw(p)}>
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function LiquidityPage() {
  return <WithMarket>{(market) => <Liquidity market={market} />}</WithMarket>;
}
