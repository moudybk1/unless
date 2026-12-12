import { connectorsForWallets, type Wallet } from "@rainbow-me/rainbowkit";
import {
  baseAccount,
  injectedWallet,
  metaMaskWallet,
  rabbyWallet,
  rainbowWallet,
  trustWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http, mock, type CreateConnectorFn } from "wagmi";
import { chain, IS_LOCAL, rpcUrl, SANDBOX_ACCOUNTS } from "./chain";

/**
 * Sandbox only: a wallet backed by one of anvil's unlocked development accounts,
 * so every flow can be clicked through without a browser extension or real funds.
 */
function sandboxWallet(index: number): CreateConnectorFn {
  const { label, address } = SANDBOX_ACCOUNTS[index];
  const id = `sandbox-${index}`;
  const KEY = "unless:sandbox-wallet";
  const make = mock({ accounts: [address], features: { reconnect: true } });
  return ((cfg: Parameters<typeof make>[0]) => {
    const inner = make(cfg);
    // The mock connector forgets its connection on reload, so the wrapper remembers which test
    // wallet was connected and lets wagmi reconnect it.
    return {
      ...inner,
      id,
      name: `Test wallet: ${label}`,
      async connect(p: Parameters<typeof inner.connect>[0]) {
        const r = await inner.connect.call(this, p as never);
        localStorage.setItem(KEY, id);
        return r;
      },
      async disconnect() {
        await inner.disconnect.call(this);
        localStorage.removeItem(KEY);
      },
      isAuthorized: async () => localStorage.getItem(KEY) === id,
    };
  }) as CreateConnectorFn;
}

/** The sandbox wallets as RainbowKit wallets, so the local build uses the same connect modal. */
const sandboxWallets = SANDBOX_ACCOUNTS.map(
  ({ label }, i) =>
    (): Wallet => ({
      id: `sandbox-${i}`,
      name: `Test wallet: ${label}`,
      iconUrl: "/brand/unless-icon-light.svg",
      iconBackground: "#ffffff",
      installed: true,
      createConnector: (details) => (cfg) => ({ ...sandboxWallet(i)(cfg), ...details }),
    }),
);

// Wallets that reach a phone by QR code go through WalletConnect, which needs a project ID from
// dashboard.reown.com. Without one the list keeps the wallets that work in this browser only:
// extensions, and Base Account (the Coinbase smart wallet), which needs no extension.
const wcProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? "";
const connectors = connectorsForWallets(
  IS_LOCAL
    ? [{ groupName: "Sandbox", wallets: [sandboxWallets[1], sandboxWallets[0], injectedWallet] }]
    : [
        {
          groupName: "Popular",
          wallets: wcProjectId
            ? [baseAccount, metaMaskWallet, rainbowWallet, trustWallet, rabbyWallet, walletConnectWallet]
            : [baseAccount, rabbyWallet, injectedWallet],
        },
      ],
  { appName: "Unless", projectId: wcProjectId },
);

export const config = createConfig({
  chains: [chain],
  connectors,
  // One chain per build, so one transport; the cast covers the union of the three possible chain IDs.
  transports: { [chain.id]: http(rpcUrl) } as Record<(typeof chain)["id"], ReturnType<typeof http>>,
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
