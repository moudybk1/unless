"use client";

import { useState } from "react";
import { BalancesCard, WithMarket } from "@/components/app";
import { ImpactCard, marketStatus } from "@/components/ImpactCard";
import { ActionGate, AmountField, Facts, Segmented, TxStatus } from "@/components/ui";
import { erc20Abi, vaultAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { amount, parseAmount } from "@/lib/format";
import { useBalances, useChainNow, useTx } from "@/lib/hooks";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { MarketView } from "@/lib/reads";

function SplitMerge({ market: m }: { market: MarketView }) {
  const now = useChainNow();
  const { data: bal } = useBalances(m);
  const tx = useTx();
  const [mode, setMode] = useState<"split" | "merge">("split");
  const [collateral, setCollateral] = useState<"usdc" | "stock">("usdc");
  const [text, setText] = useState("");

  const isStock = collateral === "stock";
  const splitting = mode === "split";
  const sym = isStock ? m.symbol : "USDC";
  const decimals = isStock ? STOCK_DECIMALS : USDC_DECIMALS;
  const dp = isStock ? 6 : 2;

  const yes = bal && (isStock ? bal.stockYes : bal.usdcYes);
  const no = bal && (isStock ? bal.stockNo : bal.usdcNo);
  const pairs = yes !== undefined && no !== undefined ? (yes < no ? yes : no) : undefined;
  const available = splitting ? bal && (isStock ? bal.stock : bal.usdc) : pairs;
  const allowance = bal && (isStock ? bal.allowance.stockVault : bal.allowance.usdcVault);

  const tradable = marketStatus(m, now).key === "open";
  // Document 02: split needs a tradable market; merge works while OPEN or VOID.
  const allowed = splitting ? tradable : m.state === 0 || m.state === 3;

  const value = parseAmount(text, decimals);
  const over = !!value && available !== undefined && value > available;
  const fieldError =
    text.trim() !== "" && value === null
      ? "Enter a number."
      : over
        ? splitting
          ? `You have ${amount(available, decimals, dp)} ${sym}.`
          : `You hold ${amount(available, decimals, dp)} matching ${sym}-YES and ${sym}-NO pairs.`
        : null;
  const ready = !!value && value > 0n && !fieldError && allowed;
  const needsApproval = ready && splitting && allowance !== undefined && allowance < value;

  async function submit() {
    if (!ready || !value) return;
    if (needsApproval) {
      await tx.send(`Approve ${sym}`, {
        address: isStock ? m.stock : m.usdc,
        abi: erc20Abi,
        functionName: "approve",
        args: [deployment.vault, value],
      });
      return;
    }
    const ok = await tx.send(`${splitting ? "Split" : "Merge"} ${sym}`, {
      address: deployment.vault,
      abi: vaultAbi,
      functionName: mode,
      args: [BigInt(m.id), isStock, value],
    });
    if (ok) setText("");
  }

  const shown = value ? amount(value, decimals, dp) : "—";

  return (
    <div className="grid items-start gap-3 lg:gap-4 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
      <section className="card p-5 sm:p-6">
        <h2 className="text-[1.75rem] leading-tight">{splitting ? "Split collateral into a pair" : "Merge a pair back"}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          {splitting
            ? "The vault takes 1 unit of collateral and gives you 1 YES token and 1 NO token."
            : "The vault burns 1 YES token and 1 NO token and returns 1 unit of collateral. No approval is needed."}
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Segmented
            label="Action"
            value={mode}
            onChange={setMode}
            options={[
              { value: "split", label: "Split" },
              { value: "merge", label: "Merge" },
            ]}
          />
          <Segmented
            label="Collateral"
            value={collateral}
            onChange={setCollateral}
            options={[
              { value: "usdc", label: "USDC" },
              { value: "stock", label: m.symbol },
            ]}
          />
        </div>

        {!allowed ? (
          <p className="mt-5 note p-4 text-sm leading-relaxed">
            {splitting
              ? "Splitting is closed because trading in this market has frozen or the market is resolved."
              : "This market is resolved. Redeem winning tokens from the Portfolio page."}
          </p>
        ) : (
          <>
            <div className="mt-5">
              <AmountField
                label={splitting ? "Collateral to split" : "Pairs to merge"}
                symbol={splitting ? sym : `${sym} pairs`}
                value={text}
                onChange={setText}
                balance={available}
                decimals={decimals}
                error={fieldError}
              />
            </div>
            <h3 className="eyebrow mt-7 text-ink-2">You receive</h3>
            <Facts
              rows={
                splitting
                  ? [
                      [`${sym}-YES`, <span key="y" className="num">{shown}</span>],
                      [`${sym}-NO`, <span key="n" className="num">{shown}</span>],
                    ]
                  : [[sym, <span key="c" className="num">{shown}</span>]]
              }
            />
            <div className="mt-6">
              <ActionGate>
                <button className="btn btn-primary w-full" disabled={!ready || tx.busy} onClick={submit}>
                  {tx.busy
                    ? "Working…"
                    : needsApproval
                      ? `Approve ${sym} (step 1 of 2)`
                      : splitting
                        ? `Split ${sym}`
                        : `Merge ${sym} pairs`}
                </button>
              </ActionGate>
              <TxStatus state={tx.state} />
            </div>
          </>
        )}
      </section>
      <div className="space-y-3 lg:space-y-4">
        <ImpactCard market={m} heading={false} />
        <BalancesCard market={m} />
      </div>
    </div>
  );
}

export default function SplitPage() {
  return <WithMarket>{(market) => <SplitMerge market={market} />}</WithMarket>;
}
