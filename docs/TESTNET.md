# Autheo testnet facts

Read from the live network on 8 December 2026 and from the Debook project's `docs/en/blockchain-config.md` (<https://github.com/SolutionsAsService/debook>).

| | |
| --- | --- |
| Network | Autheo Testnet (EVM) |
| Chain id | `21270` (`0x5316`), confirmed with `eth_chainId` |
| EVM RPC | `https://rpc.testnet.autheo.com` |
| Cosmos RPC / REST | `https://cosmos-rpc.testnet.autheo.com`, `https://rest.testnet.autheo.com` (the REST root answered 501; endpoints below it were not tested) |
| Currency | THEO, 18 decimals |
| Faucet | <https://faucet.testnet.autheo.com> (a web page) |
| EVM explorer | <https://evm-explorer.testnet.autheo.com> (Blockscout) |
| Cosmos explorer | <https://cosmos.testnet.autheo.com> |
| Retired | the old testnet, chain id 785: do not use |

## What was checked
- The RPC answers `eth_chainId`, `eth_blockNumber`, `eth_gasPrice` (7 wei), and the latest block has a `baseFeePerGas` (EIP-1559 style fees).
- Contract code compiled by solc 0.8.24 runs there: the Debook `BookingProof` contract at `0xb692755BAB064d32efB10F6853039861A3225e43` has code on chain, and it uses `PUSH0`, so the Shanghai instruction set is supported.
- `eth_estimateGas` for a contract creation works, so `--dry-run` runs against the real network.
- The explorer is Blockscout, which has an Etherscan-compatible and a v2 API.

## What was not checked
- **A real deployment from this tool to the testnet.** It needs a funded wallet, and the faucet is a web form. The deploy path is tested on a local EVM instead. Do one deployment of `contracts/Counter.sol` and tell us what happens.
- **Source verification (`--verify`).** It posts the standard JSON input to Blockscout's `/api/v2/smart-contracts/{address}/verification/via/standard-input`. That route is Blockscout's documented one, but it has not been run against this explorer. The tool reports the explorer's answer and never fails a deployment because of it.
- Mainnet. It is not set up here; any other network is a custom `--rpc` and `--chain-id` with `--yes`.
