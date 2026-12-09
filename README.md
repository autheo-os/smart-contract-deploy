# smart-contract-deploy

Compile and deploy a Solidity smart contract to the **Autheo testnet** with one command. No Docker, no Foundry, no Hardhat: Node 20+ and a funded test wallet.

```bash
npm install
npm run check                                    # RPC, chain id 21270, latest block, gas price
node bin/sc-deploy.js deploy contracts/Counter.sol --dry-run
node bin/sc-deploy.js deploy contracts/Counter.sol
```

The first command that sends anything asks for your testnet private key with a hidden prompt (or reads `AUTHEO_PRIVATE_KEY` if you set it for the session). The result is the contract address, the transaction hash, links to the explorer, and a record saved to `deployments/testnet-21270.json`.

## Get test funds
1. Make a **dedicated test wallet** (never a key that holds real value).
2. Request THEO at <https://faucet.testnet.autheo.com>.
3. `node bin/sc-deploy.js check --address 0xYourAddress` shows the balance.

Gas is very cheap on the testnet (the gas price was 7 wei when this was written), so a small contract costs a negligible amount.

## Commands

| Command | What it does |
| --- | --- |
| `check [--address 0x…]` | Reads the RPC: chain id, block number, gas price, and a balance. Needs no key. |
| `compile <file.sol>` | Compiles with the bundled solc 0.8.24 and lists the contracts and any warnings. |
| `deploy <file.sol>` | Compiles, estimates gas, checks the balance, deploys, waits for confirmation, checks the code exists, saves the record. |

`deploy` options: `--contract <Name>` when the file has several, `--args '["hello", 42]'` for constructor arguments, `--dry-run` (estimates, sends nothing), `--verify` (asks the explorer to verify the source, best effort), `--confirmations <n>`, `--no-save`, `--json`.

```bash
# a contract with a constructor argument
node bin/sc-deploy.js deploy contracts/Greeter.sol --args '["hello Autheo"]'
```

## Use it as a function

```js
import { deployContract } from './src/index.js';

const rec = await deployContract({
  file: 'contracts/Greeter.sol',
  args: ['hello Autheo'],
  privateKey: process.env.AUTHEO_PRIVATE_KEY,   // or omit it to be asked
});
console.log(rec.address, rec.links.address);
```

`deployContract` returns `{ address, txHash, blockNumber, gasUsed, abi, links, estimate, … }`. With `dryRun: true` it returns the estimate only.

## Safety rules built in
- **Testnet by default.** Any other network needs `--rpc`, `--chain-id` and `--yes`. The tool confirms the RPC's real chain id before it signs anything and refuses a mismatch.
- **The key never touches a file or an argument.** It is read from `AUTHEO_PRIVATE_KEY` or a hidden prompt, and is never printed or saved. `--key` and `--private-key` are rejected.
- **No funds, no send.** It checks the deployer's balance against the estimate first and points to the faucet.
- **Nothing is deployed twice by accident:** a deployment is recorded with the transaction hash, block and address.

## Contracts included
`contracts/Counter.sol` (no arguments) and `contracts/Greeter.sol` (one constructor argument). Put your own `.sol` anywhere; relative imports and `node_modules` packages (for example `@openzeppelin/contracts` after `npm i`) resolve. The Debook project's `BookingProof.sol` deploys the same way.

## Network facts
See [docs/TESTNET.md](docs/TESTNET.md): chain id 21270, RPC, explorer, faucet, what was checked and what was not.

## Tests
`npm test` runs 18 checks against a real in-process EVM (ganache): compile, deploy, constructor arguments, calls on the deployed contract, balance and chain-id guards, key rules, and the command line. `npm run test:live` adds 2 read-only checks (chain id, and a dry run) against the live Autheo testnet. Nothing in the tests sends a transaction to the real testnet.

## Licence
Proprietary. Copyright (c) 2026 Autheo. All rights reserved. See [LICENSE](LICENSE).
