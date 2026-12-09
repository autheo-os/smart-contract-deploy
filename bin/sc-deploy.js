#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs as nodeParse } from 'node:util';
import { checkNetwork, compile, deployContract, parseArgs, pickContract } from '../src/index.js';
import { verifySource } from '../src/verify.js';
import { resolveNetwork } from '../src/networks.js';
import { Wallet } from 'ethers';
import { normalizeKey } from '../src/key.js';

const HELP = `sc-deploy: compile and deploy a Solidity contract to the Autheo testnet.

  sc-deploy check [--address 0x...]            RPC, chain id, block, gas price and (optionally) a balance
  sc-deploy compile <file.sol>                 compile and list the contracts, with warnings
  sc-deploy deploy <file.sol> [options]        compile, estimate, deploy, confirm, save, print explorer links

deploy options
  --contract <Name>      which contract, when the file has several
  --args '<json array>'  constructor arguments, e.g. '["hello", 42]'
  --dry-run              compile and estimate gas; sends nothing
  --verify               ask the explorer to verify the source after deploying (best effort)
  --confirmations <n>    blocks to wait for (default 1)
  --no-save              do not write deployments/<network>-<chain>.json
  --json                 print the record as JSON only

network options (default: the Autheo testnet, chain 21270)
  --network testnet | --rpc <url> --chain-id <n> --yes   (anything but the testnet needs --yes)

The private key is read from AUTHEO_PRIVATE_KEY or asked for with a hidden prompt. It is never accepted as an argument.
`;

const options = {
  contract: { type: 'string' }, args: { type: 'string' }, network: { type: 'string' }, rpc: { type: 'string' }, 'chain-id': { type: 'string' },
  address: { type: 'string' }, confirmations: { type: 'string' }, 'dry-run': { type: 'boolean' }, verify: { type: 'boolean' },
  'no-save': { type: 'boolean' }, json: { type: 'boolean' }, yes: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  'private-key': { type: 'string' }, key: { type: 'string' },
};

async function main(argv) {
  const { values: v, positionals } = nodeParse({ args: argv, options, allowPositionals: true });
  if (v['private-key'] || v.key) throw new Error('Keys are not accepted as arguments (they end up in shell history). Set AUTHEO_PRIVATE_KEY or use the hidden prompt.');
  const [cmd, file] = positionals;
  if (v.help || !cmd) { process.stdout.write(HELP); return 0; }
  const net = { network: v.network, rpc: v.rpc, chainId: v['chain-id'] };
  const say = (s) => { if (!v.json) console.log(s); };

  if (cmd === 'check') {
    let address = v.address;
    if (!address && process.env.AUTHEO_PRIVATE_KEY) address = new Wallet(normalizeKey(process.env.AUTHEO_PRIVATE_KEY)).address;
    const r = await checkNetwork({ ...net, address });
    if (v.json) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`${r.network.name}  ${r.network.rpcUrl}`);
      console.log(`  chain id   ${r.reportedChainId} ${r.ok ? '(matches)' : `(EXPECTED ${r.network.chainId})`}`);
      console.log(`  block      ${r.blockNumber}`);
      console.log(`  gas price  ${r.gasPrice} wei`);
      if (r.address) console.log(`  balance    ${r.balance} ${r.network.currency}  (${r.address})`);
      if (r.address && r.balanceWei === '0' && r.network.faucet) console.log(`  no funds yet: ${r.network.faucet}`);
      if (!r.address) console.log('  add --address 0x... to see a balance');
    }
    return r.ok ? 0 : 1;
  }

  if (cmd === 'compile') {
    if (!file) throw new Error('Usage: sc-deploy compile <file.sol>');
    const r = compile({ file });
    for (const [n, c] of Object.entries(r.contracts)) console.log(`${c.abstract ? 'abstract ' : ''}${n}  ${c.abstract ? '' : (c.bytecode.length - 2) / 2 + ' bytes'}`);
    for (const w of r.warnings) console.error(w);
    console.log(`compiler ${r.compiler}`);
    return 0;
  }

  if (cmd === 'deploy') {
    if (!file) throw new Error('Usage: sc-deploy deploy <file.sol> [--contract Name] [--args \'[...]\']');
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
    const rec = await deployContract({
      file, contract: v.contract, args: parseArgs(v.args), ...net, dryRun: v['dry-run'], allowMainnet: v.yes,
      confirmations: v.confirmations ? Number(v.confirmations) : 1, save: v['no-save'] ? false : undefined,
    });
    if (rec.deployed && v.verify) {
      const network = resolveNetwork(net);
      rec.verification = await verifySource({ network, address: rec.address, file, contract: rec.contract });
    }
    if (v.json) { const { abi, ...rest } = rec; console.log(JSON.stringify(rest, null, 2)); return 0; }
    say(`${rec.dryRun ? 'DRY RUN  ' : ''}${rec.contract} on ${rec.network.name} (chain ${rec.network.chainId})`);
    say(`  deployer   ${rec.deployer}`);
    say(`  estimate   ${rec.estimate.gas} gas, about ${rec.estimate.cost} native token`);
    for (const w of rec.warnings || []) console.error(w);
    if (rec.deployed) {
      say(`  address    ${rec.address}`);
      say(`  tx         ${rec.txHash}  (block ${rec.blockNumber}, gas used ${rec.gasUsed})`);
      if (rec.links?.address) { say(`  explorer   ${rec.links.address}`); say(`  tx page    ${rec.links.tx}`); }
      if (rec.savedTo) say(`  saved      ${rec.savedTo}`);
      if (rec.verification) say(`  verify     ${rec.verification.message}`);
    } else say('  nothing was sent.');
    return 0;
  }
  throw new Error(`Unknown command "${cmd}". Run sc-deploy --help.`);
}

main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error('Error: ' + e.message); process.exit(1); });
