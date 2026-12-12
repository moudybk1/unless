"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { ConnectButton as RkConnectButton } from "@rainbow-me/rainbowkit";
import { useConnection, useDisconnect, useSignMessage } from "wagmi";
import { explorerUrl } from "@/lib/chain";
import { amount as fmtAmount, errorText, shortAddress } from "@/lib/format";
import { saveAttestation, useAttested, type TxState } from "@/lib/hooks";
import { ATTESTATION_STATEMENT } from "@/lib/markets";
import { SITE_URL } from "@/lib/site";

/** Official horizontal lockup, never redrawn. `tone` is the surface it sits on. */
export function Logo({ tone, className = "" }: { tone: "light" | "dark"; className?: string }) {
  return (
    <Link href={SITE_URL || "/"} aria-label="Unless home" className={`inline-flex shrink-0 ${className}`}>
      <Image
        src={tone === "light" ? "/brand/unless-logo-light.png" : "/brand/unless-logo-dark.png"}
        alt="Unless"
        width={736}
        height={176}
        priority
        className="h-8 w-auto"
      />
    </Link>
  );
}

/** The app's own button; RainbowKit's modals do the connecting, the account and the network switch. */
export function ConnectButton({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const dark = tone === "dark";
  const cls = dark ? "btn btn-sm btn-primary" : "btn btn-primary w-full";
  return (
    <RkConnectButton.Custom>
      {({ account, chain, mounted, openAccountModal, openChainModal, openConnectModal }) => {
        // Before mount the wallet state is unknown, so the button keeps its place but stays hidden.
        if (!mounted)
          return (
            <button className={cls} aria-hidden tabIndex={-1} style={{ visibility: "hidden" }}>
              Connect wallet
            </button>
          );
        if (!account)
          return (
            <button className={cls} onClick={openConnectModal}>
              {dark ? (
                <span>
                  Connect<span className="hidden sm:inline">&nbsp;wallet</span>
                </span>
              ) : (
                "Connect wallet to continue"
              )}
            </button>
          );
        if (chain?.unsupported)
          return (
            <button className={cls} onClick={openChainModal}>
              Switch to Base
            </button>
          );
        return (
          <button className={cls} onClick={openAccountModal}>
            <span className="pulse" aria-hidden />
            {/* Phones get the last four characters only, so the app bar keeps one row. */}
            <span className="num">
              <span className="hidden sm:inline">{account.address.slice(0, 6)}</span>…{account.address.slice(-4)}
            </span>
          </button>
        );
      }}
    </RkConnectButton.Custom>
  );
}

/**
 * Document 02, "Non-US geofence": when a wallet first connects, the user signs a
 * statement that they are not a US resident and are not in a sanctioned country.
 */
export function AttestationDialog() {
  const { address, isConnected } = useConnection();
  const attested = useAttested();
  const { mutateAsync: sign, isPending, error } = useSignMessage();
  const { mutate: disconnect } = useDisconnect();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (isConnected && !attested) {
      if (!d.open) d.showModal();
    } else if (d.open) d.close();
  }, [isConnected, attested]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(92vw,32rem)] rounded-frame bg-paper p-0 text-ink shadow-lift"
    >
      <div className="p-6 sm:p-8">
        <p className="eyebrow text-ink-2">Before you trade</p>
        <h2 id={titleId} className="mt-3 text-[1.75rem] leading-tight">
          One statement before you trade
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-2">
          Stock tokens are available only to people in eligible regions outside the US. Sign this
          message with your wallet. It costs no gas and is stored only in this browser.
        </p>
        <blockquote className="note mt-5 p-4 text-sm leading-relaxed">
          {ATTESTATION_STATEMENT}
        </blockquote>
        {error && (
          <p className="error mt-3 text-sm" role="alert">
            {errorText(error)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            className="btn btn-primary"
            disabled={isPending}
            onClick={async () => {
              if (!address) return;
              try {
                const signature = await sign({ message: ATTESTATION_STATEMENT });
                saveAttestation(address, signature);
              } catch {
                /* shown through `error` */
              }
            }}
          >
            {isPending ? "Waiting for your wallet…" : "Sign statement"}
          </button>
          <button className="btn btn-outline" onClick={() => disconnect()}>
            Disconnect
          </button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Shows its children only to a connected wallet that has signed the statement. Until then the
 * action's place is taken by a connect button, or by one line of text when `quiet` (a page shows
 * one connect button, not one per action).
 */
export function ActionGate({
  children,
  quiet,
  className = "",
}: {
  children: React.ReactNode;
  quiet?: boolean;
  className?: string;
}) {
  const { isConnected } = useConnection();
  const attested = useAttested();
  if (!isConnected)
    return quiet ? (
      <p className="mt-3 text-sm text-ink-2">Connect a wallet to use this.</p>
    ) : (
      <div className={className}>
        <ConnectButton tone="light" />
      </div>
    );
  if (!attested)
    return <p className={`text-sm text-ink-2 ${className || "mt-3"}`}>Sign the non-US statement to continue.</p>;
  return <>{children}</>;
}

export function TxStatus({ state }: { state: TxState }) {
  if (state.status === "idle") return null;
  const link = "hash" in state && state.hash ? explorerUrl("tx", state.hash) : null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
        state.status === "error" ? "error border-2 border-ink" : "border-line text-ink"
      }`}
    >
      {state.status === "wallet" && <>Confirm in your wallet: {state.label}.</>}
      {state.status === "mining" && <>Waiting for confirmation: {state.label}.</>}
      {state.status === "done" && <>Confirmed: {state.label}.</>}
      {state.status === "error" && (
        <>
          {state.label} failed. {state.error}
        </>
      )}
      {"hash" in state && state.hash && (
        <span className="num ml-2 text-xs text-ink-2">
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="underline">
              {shortAddress(state.hash)}
            </a>
          ) : (
            shortAddress(state.hash)
          )}
        </span>
      )}
    </div>
  );
}

export function AmountField({
  label,
  symbol,
  value,
  onChange,
  balance,
  decimals,
  max,
  error,
}: {
  /** A ticker inside it keeps its casing: wrap it in `normal-case`. */
  label: React.ReactNode;
  symbol: string;
  value: string;
  onChange: (v: string) => void;
  balance?: bigint;
  decimals: number;
  /** Largest amount the Max button fills in. Defaults to the balance. */
  max?: bigint;
  error?: string | null;
}) {
  const id = useId();
  const cap = max ?? balance;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="eyebrow text-ink-2">
          {label}
        </label>
        {balance !== undefined && (
          <span className="text-xs text-ink-2">
            Balance <span className="num">{fmtAmount(balance, decimals)}</span>
          </span>
        )}
      </div>
      <div className="relative mt-2">
        <input
          id={id}
          className="field pr-32"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="absolute inset-y-0 right-2 flex items-center gap-2">
          <span className="font-display text-[15px] font-semibold">{symbol}</span>
          {cap !== undefined && cap > 0n && (
            <button
              type="button"
              className="rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-medium text-ink hover:border-ink pointer-coarse:min-h-9"
              onClick={() => onChange(formatExact(cap, decimals))}
            >
              Max
            </button>
          )}
        </div>
      </div>
      {error && (
        <p id={`${id}-err`} className="error mt-1.5 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

function formatExact(v: bigint, decimals: number) {
  const s = v.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, -decimals);
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** `tone: "cobalt"` marks the YES option: Cobalt is YES, Obsidian is NO. */
  options: { value: T; label: string; tone?: "cobalt" }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col rounded-full bg-alabaster p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-10 rounded-full px-4 text-sm font-medium transition-colors ${
            value !== o.value ? "text-ink-2 hover:text-ink" : o.tone ? "bg-cobalt text-white" : "bg-obsidian text-alabaster"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A labelled row of read-only facts. */
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="mt-2 divide-y divide-line-soft text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-6 py-2.5">
          <dt className="text-ink-2">{k}</dt>
          <dd className="text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AddressLink({ address }: { address: string }) {
  const url = explorerUrl("address", address);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="num underline" title={address}>
      {shortAddress(address)}
    </a>
  ) : (
    <span className="num" title={address}>
      {shortAddress(address)}
    </span>
  );
}
