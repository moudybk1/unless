"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { PublicClient } from "viem";
import { useConnection, usePublicClient } from "wagmi";
import { WithMarket } from "@/components/app";
import { ActionGate, AddressLink, Facts, TxStatus } from "@/components/ui";
import { attestedResolverAbi, priceResolverAbi, vaultAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { countdown, usd, utc } from "@/lib/format";
import { useChainNow, useResolver, useTx } from "@/lib/hooks";
import { RULES, STATE_LABEL } from "@/lib/markets";
import { findQualifyingRound, type MarketView, type ResolverInfo } from "@/lib/reads";

const NO_DELAY = 3600; // resolveNo opens one hour after the deadline
const CANCEL_WINDOW = 7200; // finalize opens two hours after a proposal
const VOID_DELAY = 7 * 86400; // emergencyVoid opens seven days after the deadline

type Tx = ReturnType<typeof useTx>;

function PricePath({ m, info, now, tx }: { m: MarketView; info: Extract<ResolverInfo, { kind: "price" }>; now: number; tx: Tx }) {
  const client = usePublicClient() as PublicClient | undefined;
  const scale = 10 ** info.feedDecimals;
  const open = m.state === 0;
  const { data: round, isFetching, isError } = useQuery({
    queryKey: ["qualifying-round", m.id, info.latest.roundId.toString()],
    queryFn: () => findQualifyingRound(client!, info),
    enabled: !!client && open,
  });
  const noOpensAt = info.deadline + NO_DELAY;
  const resolver = { address: m.resolver, abi: priceResolverAbi } as const;

  return (
    <>
      <Facts
        rows={[
          ["Feed", <AddressLink key="f" address={info.feed} />],
          ["Threshold", <span key="t" className="num">{info.above ? "at or above" : "at or below"} {usd(Number(info.threshold) / scale, 0)}</span>],
          ["Window opens", <span key="s" className="num">{utc(info.startTime)}</span>],
          ["Deadline", <span key="d" className="num">{utc(info.deadline)}</span>],
          [
            "Latest feed round",
            <span key="l" className="num">
              {usd(Number(info.latest.answer) / scale)} · {utc(info.latest.updatedAt)}
            </span>,
          ],
        ]}
      />
      {open && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="box p-5">
            <h3 className="text-xl">Resolve YES</h3>
            <p className="mt-1 min-h-[3.75rem] text-sm leading-relaxed text-ink-2">
              {round ? (
                <>
                  Round <span className="num">{round.roundId.toString()}</span> recorded{" "}
                  <span className="num">{usd(Number(round.answer) / scale)}</span> on{" "}
                  <span className="num">{utc(round.updatedAt)}</span>. It meets the threshold.
                </>
              ) : isFetching ? (
                "Looking through the feed rounds since the window opened…"
              ) : isError ? (
                "The feed rounds could not be read, so it is not known whether one meets the threshold. Reload the page to try again."
              ) : (
                "No feed round inside the window meets the threshold yet."
              )}
            </p>
            <ActionGate className="mt-3">
              <button
                className="btn btn-primary mt-3 w-full"
                disabled={!round || tx.busy}
                onClick={() => round && tx.send("Resolve YES", { ...resolver, functionName: "resolveYes", args: [round.roundId] })}
              >
                Resolve YES with this round
              </button>
            </ActionGate>
          </div>
          <div className="box p-5">
            <h3 className="text-xl">Resolve NO</h3>
            <p className="mt-1 min-h-[3.75rem] text-sm leading-relaxed text-ink-2">
              {now >= noOpensAt ? (
                "The deadline passed more than an hour ago and YES has not been resolved."
              ) : (
                <>
                  Opens <span className="num">{utc(noOpensAt)}</span>, in{" "}
                  <span className="num">{countdown(noOpensAt - now)}</span>.
                </>
              )}
            </p>
            <ActionGate quiet>
              <button
                className="btn btn-ink mt-3 w-full"
                disabled={now < noOpensAt || tx.busy}
                onClick={() => tx.send("Resolve NO", { ...resolver, functionName: "resolveNo" })}
              >
                Resolve NO
              </button>
            </ActionGate>
          </div>
        </div>
      )}
    </>
  );
}

function AttestedPath({ m, info, now, tx }: { m: MarketView; info: Extract<ResolverInfo, { kind: "attested" }>; now: number; tx: Tx }) {
  const { address } = useConnection();
  const [source, setSource] = useState("");
  const isReporter = !!address && address.toLowerCase() === info.reporter.toLowerCase();
  const open = m.state === 0;
  const p = info.proposal;
  const finalizeAt = p.proposedAt + CANCEL_WINDOW;
  const resolver = { address: m.resolver, abi: attestedResolverAbi } as const;
  const validSource = /^https?:\/\/\S+$/.test(source.trim());
  const safeUrl = /^https?:\/\//.test(p.sourceUrl) ? p.sourceUrl : null;

  return (
    <>
      <p className="note p-4 text-sm leading-relaxed">
        The team reports the outcome of this market. Only the reporter can cancel a report, so a
        compromised reporter could finalize a wrong outcome.
      </p>
      <Facts
        rows={[
          ["Reporter", <AddressLink key="r" address={info.reporter} />],
          ["Deadline", <span key="d" className="num">{utc(info.deadline)}</span>],
          [
            "Report",
            p.active ? (
              <span key="p">
                {m.state === 1 || m.state === 2 ? "Finalized" : "Proposed"} {p.yes ? "YES" : "NO"}, reported{" "}
                <span className="num">{utc(p.proposedAt)}</span>
              </span>
            ) : (
              "No report yet"
            ),
          ],
          ...(p.active
            ? ([
                [
                  "Source",
                  safeUrl ? (
                    <a key="s" href={safeUrl} target="_blank" rel="noreferrer noopener" className="break-all text-cobalt underline">
                      {safeUrl}
                    </a>
                  ) : (
                    <span key="s" className="break-all">{p.sourceUrl || "—"}</span>
                  ),
                ],
              ] as [string, React.ReactNode][])
            : []),
        ]}
      />
      {open && p.active && (
        <div className="mt-6 box p-5">
          <h3 className="text-xl">Finalize the report</h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">
            {now >= finalizeAt ? (
              "Two hours have passed without a cancel. Anyone can finalize."
            ) : (
              <>
                Opens <span className="num">{utc(finalizeAt)}</span>, in{" "}
                <span className="num">{countdown(finalizeAt - now)}</span>. Until then the reporter can cancel.
              </>
            )}
          </p>
          <ActionGate className="mt-3">
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={now < finalizeAt || tx.busy} onClick={() => tx.send("Finalize", { ...resolver, functionName: "finalize" })}>
                Finalize {p.yes ? "YES" : "NO"}
              </button>
              {isReporter && (
                <button className="btn btn-outline" disabled={tx.busy} onClick={() => tx.send("Cancel the report", { ...resolver, functionName: "cancel" })}>
                  Cancel the report
                </button>
              )}
            </div>
          </ActionGate>
        </div>
      )}
      {open && !p.active && isReporter && (
        <div className="mt-6 box p-5">
          <h3 className="text-xl">Report the outcome</h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">
            You are connected as the reporter. YES may be proposed once the source is published. NO may
            be proposed only after the deadline.
          </p>
          <label htmlFor="source-url" className="mt-4 block text-sm font-medium">
            Source URL
          </label>
          <input
            id="source-url"
            className="field mt-1.5 !font-sans !text-sm"
            type="url"
            placeholder="https://"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              disabled={!validSource || tx.busy}
              onClick={() => tx.send("Propose YES", { ...resolver, functionName: "propose", args: [true, source.trim()] })}
            >
              Propose YES
            </button>
            <button
              className="btn btn-ink"
              disabled={!validSource || now <= info.deadline || tx.busy}
              onClick={() => tx.send("Propose NO", { ...resolver, functionName: "propose", args: [false, source.trim()] })}
            >
              Propose NO
            </button>
          </div>
          {now <= info.deadline && <p className="mt-2 text-xs text-ink-2">NO opens after {utc(info.deadline)}.</p>}
        </div>
      )}
    </>
  );
}

function Resolve({ market: m }: { market: MarketView }) {
  const now = useChainNow();
  const { data: info } = useResolver(m);
  const tx = useTx();
  const voidAt = m.deadline + VOID_DELAY;
  const rules = RULES[m.resolverKind];

  return (
    <div className="grid items-start gap-3 lg:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[1.75rem] leading-tight">{m.resolverKind === "price" ? "Chainlink price path" : "Attestation path"}</h2>
          <span className="badge">
            {m.state === 0 && <span className="pulse" aria-hidden />}
            {STATE_LABEL[m.state]}
          </span>
        </div>
        {m.state !== 0 && (
          <p className="mt-4 note p-4 text-sm leading-relaxed">
            {m.state === 3
              ? "This market is void. Every token redeems for half of its collateral from the Portfolio page."
              : `The outcome is ${m.state === 1 ? "YES" : "NO"}. Winning tokens redeem 1:1 from the Portfolio page.`}
          </p>
        )}
        <div className="mt-4">
          {!info || now === undefined ? (
            <div className="skeleton h-48" aria-busy="true" aria-label="Reading the resolver" />
          ) : info.kind === "price" ? (
            <PricePath m={m} info={info} now={now} tx={tx} />
          ) : (
            <AttestedPath m={m} info={info} now={now} tx={tx} />
          )}
        </div>
        <TxStatus state={tx.state} />
      </section>

      <div className="space-y-3 lg:space-y-4">
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">Resolution rules</h2>
          <ul className="mt-3 space-y-3 text-sm leading-relaxed text-ink-2">
            {rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">Void</h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">{RULES.void}</p>
          {m.state === 0 && now !== undefined && (
            <>
              <p className="mt-3 text-sm text-ink-2">
                {now > voidAt ? "The market can be voided now." : <>Opens <span className="num">{utc(voidAt)}</span>.</>}
              </p>
              <ActionGate quiet>
                <button
                  className="btn btn-outline mt-3 w-full"
                  disabled={now <= voidAt || tx.busy}
                  onClick={() => tx.send("Void the market", { address: deployment.vault, abi: vaultAbi, functionName: "emergencyVoid", args: [BigInt(m.id)] })}
                >
                  Void this market
                </button>
              </ActionGate>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default function ResolvePage() {
  return <WithMarket>{(market) => <Resolve market={market} />}</WithMarket>;
}
