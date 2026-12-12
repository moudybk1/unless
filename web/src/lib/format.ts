import { BaseError, ContractFunctionRevertedError, formatUnits, parseUnits, toFunctionSelector } from "viem";

export const usd = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: dp,
        maximumFractionDigits: dp,
      });

// A value that rounds to zero is shown as +0.00, never as a negative zero.
const sign = (n: number, dp: number) => {
  const v = Number(n.toFixed(dp));
  return v < 0 ? "−" : v > 0 ? "+" : "";
};

export const signedUsd = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : `${sign(n, 2)}${usd(Math.abs(n))}`;

export const signedPct = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : `${sign(n * 100, 2)}${Math.abs(n * 100).toFixed(2)}%`;

/** Token amount with up to `dp` decimals, trailing zeros trimmed. */
export function amount(value: bigint | null | undefined, decimals: number, dp = 4): string {
  if (value == null) return "—";
  const n = Number(formatUnits(value, decimals));
  // A balance too small for `dp` decimals reads "<0.01", never "0", so it is not mistaken for none.
  if (value > 0n && Number(n.toFixed(dp)) === 0) return `<${(10 ** -dp).toFixed(dp)}`;
  return n.toLocaleString("en-US", { maximumFractionDigits: dp });
}

/** Parses user input; returns null for empty or invalid text. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  try {
    return parseUnits(t as `${number}`, decimals);
  } catch {
    return null;
  }
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const utc = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }) + " UTC";

export function countdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return "00:00:00";
  const d = Math.floor(secondsLeft / 86400);
  const h = Math.floor((secondsLeft % 86400) / 3600);
  const m = Math.floor((secondsLeft % 3600) / 60);
  const s = Math.floor(secondsLeft % 60);
  const p = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${p(h)}:${p(m)}:${p(s)}` : `${p(h)}:${p(m)}:${p(s)}`;
}

/** Shortens a wallet or RPC error to one readable line. */
const CLOSED = "This market is frozen or resolved, so trading and new liquidity are closed.";
const REVERTS: Record<string, string> = {
  NotTradable: CLOSED,
  MarketNotTradable: CLOSED,
  WrongState: "The market is not in the right state for this action.",
  TooEarly: "It is too early for this action.",
  Expired: "The transaction took too long to confirm. Try again.",
  Slippage: "The price moved more than 1% against you. Try again.",
  PriceMoved: "A pool price moved more than 1% since this page read it. Try again.",
  RoundOutsideWindow: "That feed round is outside the market window.",
  ThresholdNotMet: "That feed round does not meet the threshold.",
  NotReporter: "Only the reporter can do this.",
  ProposalActive: "A report is already active.",
  NoActiveProposal: "There is no active report.",
  NoBeforeDeadline: "NO can be proposed only after the deadline.",
  ERC20InsufficientBalance: "Your balance is too low for this amount.",
  ERC20InsufficientAllowance: "The token approval is too low. Approve again.",
};
const HOOK_CLOSED = toFunctionSelector("MarketNotTradable()");

export function errorText(e: unknown): string {
  const revert = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
  const data = revert instanceof ContractFunctionRevertedError ? revert.data : undefined;
  if (data?.errorName === "WrappedError" && String(data.args?.[2]).startsWith(HOOK_CLOSED)) return CLOSED;
  if (data && REVERTS[data.errorName]) return REVERTS[data.errorName];
  const err = e as { shortMessage?: string; message?: string };
  const msg = err?.shortMessage ?? err?.message ?? "Something went wrong.";
  if (/user rejected|denied/i.test(msg)) return "You rejected the request in your wallet.";
  return msg.split("\n")[0].slice(0, 220);
}
