"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Attribution } from "ox/erc8021";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { parseUnits, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { useConnection, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import { erc20Abi } from "./abi";
import { chain, deployment, IS_DEPLOYED } from "./chain";
import { errorText } from "./format";
import {
  fetchBalances,
  fetchHistory,
  fetchImpact,
  fetchMarkets,
  fetchPositions,
  fetchResolver,
  type Impact,
  type MarketView,
} from "./reads";

const usePc = () => usePublicClient() as PublicClient | undefined;

export function useMarkets() {
  const client = usePc();
  return useQuery({
    queryKey: ["markets"],
    queryFn: () => fetchMarkets(client!),
    enabled: IS_DEPLOYED && !!client,
    refetchInterval: 20_000,
  });
}

export function useMarket(id: number) {
  const q = useMarkets();
  return { ...q, market: q.data?.find((m) => m.id === id) };
}

export function useImpact(m: MarketView | undefined) {
  const client = usePc();
  return useQuery({
    queryKey: ["impact", m?.id],
    queryFn: () => fetchImpact(client!, m!),
    enabled: !!client && !!m,
    refetchInterval: 12_000,
  });
}

export function useBalances(m: MarketView | undefined) {
  const client = usePc();
  const { address } = useConnection();
  return useQuery({
    queryKey: ["balances", m?.id, address],
    queryFn: () => fetchBalances(client!, m!, address!),
    enabled: !!client && !!m && !!address,
    refetchInterval: 15_000,
  });
}

export function useResolver(m: MarketView | undefined) {
  const client = usePc();
  return useQuery({
    queryKey: ["resolver", m?.id],
    queryFn: () => fetchResolver(client!, m!),
    enabled: !!client && !!m,
    refetchInterval: 15_000,
  });
}

export function useHistory(m: MarketView | undefined) {
  const client = usePc();
  return useQuery({
    queryKey: ["history", m?.id],
    queryFn: () => fetchHistory(client!, m!),
    enabled: !!client && !!m,
    refetchInterval: 20_000,
  });
}

export function usePositions(m: MarketView | undefined, impact: Impact | undefined) {
  const client = usePc();
  const { address } = useConnection();
  return useQuery({
    queryKey: ["positions", m?.id, address, impact?.block.toString()],
    queryFn: () => fetchPositions(client!, m!, address!, impact!),
    enabled: !!client && !!m && !!address && !!impact,
    // The key follows the price block: keep this wallet's last positions on screen while the next block's load.
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === m?.id && prevQuery?.queryKey[2] === address ? prev : undefined,
  });
}

/**
 * Chain time in seconds, ticking once a second. Contracts compare against block.timestamp,
 * so countdowns follow the chain's clock (the next block's timestamp), not the device clock.
 */
export function useChainNow(): number | undefined {
  const client = usePc();
  const { data } = useQuery({
    queryKey: ["chain-time"],
    queryFn: async () => {
      const block = await client!
        .getBlock({ blockTag: "pending" })
        .catch(() => client!.getBlock({ blockTag: "latest" }));
      return { chain: Number(block.timestamp), local: Date.now() };
    },
    enabled: IS_DEPLOYED && !!client,
    refetchInterval: 15_000,
  });
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!data) return undefined;
  return data.chain + Math.floor((Date.now() - data.local) / 1000);
}

// ---- Builder Code (document 02): an ERC-8021 suffix on every write. ----
const builderCode = process.env.NEXT_PUBLIC_BUILDER_CODE;
const BUILDER_SUFFIX: Hex | undefined = builderCode
  ? Attribution.toDataSuffix({ codes: [builderCode] })
  : undefined;

export type TxRequest = {
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};

export type TxState =
  | { status: "idle" }
  | { status: "wallet" | "mining"; label: string; hash?: Hex }
  | { status: "done"; label: string; hash: Hex }
  | { status: "error"; label: string; error: string };

/** Simulate, send with the Builder Code suffix, wait for the receipt, then refresh every read. */
export function useTx() {
  const client = usePc();
  const { address, chainId } = useConnection();
  const { mutateAsync } = useWriteContract();
  const { mutateAsync: switchChain } = useSwitchChain();
  const queryClient = useQueryClient();
  const [state, setState] = useState<TxState>({ status: "idle" });

  const send = useCallback(
    async (label: string, req: TxRequest): Promise<boolean> => {
      if (!client || !address) return false;
      setState({ status: "wallet", label });
      try {
        // A wallet on another network would otherwise send there and never confirm on Base.
        if (chainId !== chain.id) await switchChain({ chainId: chain.id });
        // Surfaces a readable revert reason before the wallet opens.
        await client.simulateContract({ ...req, account: address } as never);
        // chainId makes the wallet client refuse to send on any other network.
        const hash = await mutateAsync({ ...req, chainId: chain.id, dataSuffix: BUILDER_SUFFIX } as never);
        setState({ status: "mining", label, hash });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("The transaction reverted.");
        await queryClient.invalidateQueries();
        setState({ status: "done", label, hash });
        return true;
      } catch (e) {
        setState({ status: "error", label, error: errorText(e) });
        return false;
      }
    },
    [client, address, chainId, mutateAsync, switchChain, queryClient],
  );

  return {
    send,
    state,
    busy: state.status === "wallet" || state.status === "mining",
    reset: () => setState({ status: "idle" }),
  };
}

/** Sandbox faucet: 10,000 mock USDC and 50 of each mock stock, one mint per token. */
export async function mintTestTokens(send: ReturnType<typeof useTx>["send"], to: Address): Promise<boolean> {
  const mint = (token: Address, value: bigint, label: string) =>
    send(label, { address: token, abi: erc20Abi, functionName: "mint", args: [to, value] });
  if (!(await mint(deployment.usdc, parseUnits("10000", 6), "Mint 10,000 test USDC"))) return false;
  for (const m of deployment.markets)
    if (!(await mint(m.stock, parseUnits("50", 8), `Mint 50 test ${m.symbol}`))) return false;
  return true;
}

// ---- Non-US statement (document 02, "Non-US geofence"): signed once per wallet. ----
const attestKey = (a: string) => `unless:attested:${a.toLowerCase()}`;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

export function saveAttestation(address: string, signature: string) {
  localStorage.setItem(attestKey(address), signature);
  listeners.forEach((l) => l());
}

export function useAttested(): boolean {
  const { address } = useConnection();
  return useSyncExternalStore(
    subscribe,
    () => !!address && !!localStorage.getItem(attestKey(address)),
    () => false,
  );
}
