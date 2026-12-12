# Contracts

Solidity 0.8.26 with Foundry, on Uniswap v4 and OpenZeppelin v5. The project started from
[uniswapfoundation/v4-template](https://github.com/uniswapfoundation/v4-template). The contracts are
unaudited and not upgradeable.

| Contract | Role |
| --- | --- |
| `ConditionalVault` | Holds the collateral and handles split, merge, resolve and redeem. The owner can only create markets. |
| `ConditionalToken` | The YES and NO ERC-20 tokens, minted and burned only by the vault. |
| `UnlessGuardHook` | Uniswap v4 hook with the pool registry, the freeze guard, price events and an average tick used for display only. |
| `UnlessRouter` | `buyStockIf`, `sellStockIf` and `seedDualLiquidity`. |
| `PriceTouchResolver` | Sets the outcome from a Chainlink feed round. |
| `AttestedResolver` | Sets the outcome from a reporter's proposal after a two-hour cancel window. |

## Test

```bash
forge test
```

The tests run on a fork of Base against the real Uniswap v4 deployment, with the block pinned so RPC
state is cached. `BASE_RPC_URL` and `FORK_BLOCK` override the defaults of `https://mainnet.base.org` and
block `68336448`.

## Scripts

| Script | Use |
| --- | --- |
| `script/mainnet.sh` | Deploys, creates and seeds on Base with `cast`. See [Deploying to Base](../docs/deploy.md). |
| `script/verify.sh` | Verifies the core contracts and every resolver on BaseScan. |
| `script/Deploy.s.sol` | Deploys the vault, the hook at a mined CREATE2 address, and the router. |
| `script/DeploySandbox.s.sol` | Deploys mocks and three seeded markets to a local fork or Base Sepolia. `../sandbox.sh` runs it. |
| `script/CreateMarket.s.sol`, `script/Seed.s.sol` | Create and seed a market with mock tokens. |

Each script lists the environment variables it reads at the top of the file.

## ABIs

`abi/` holds the ABIs that the web app's tests compare against. Regenerate one after changing a contract.

```bash
forge inspect UnlessRouter abi --json > abi/UnlessRouter.json
```
