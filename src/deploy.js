import fs from 'node:fs';
import path from 'node:path';
import { ContractFactory, JsonRpcProvider, formatEther, Interface } from 'ethers';
import { compile, pickContract } from './compile.js';
import { resolveNetwork } from './networks.js';
import { getPrivateKey, walletFromKey } from './key.js';

/** Parse constructor arguments: a JSON array, e.g. '["hello", 42]'. */
export function parseArgs(text) {
  if (text === undefined || text === '') return [];
  let v;
  try { v = JSON.parse(text); } catch { throw new Error('--args must be a JSON array, for example \'["hello", 42]\'.'); }
  if (!Array.isArray(v)) throw new Error('--args must be a JSON array, for example \'["hello", 42]\'.');
  return v;
}

export function explorerLinks(network, { address, txHash }) {
  if (!network.explorer) return {};
  return { address: address && `${network.explorer}/address/${address}`, tx: txHash && `${network.explorer}/tx/${txHash}` };
}

/** Read-only network facts: no key needed. */
export async function checkNetwork(opts = {}) {
  const network = resolveNetwork(opts);
  const provider = new JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true });
  try {
    const [reported, block, fee] = await Promise.all([provider.send('eth_chainId', []), provider.getBlockNumber(), provider.getFeeData()]);
    const chainId = Number(BigInt(reported));
    const out = { network, ok: chainId === network.chainId, reportedChainId: chainId, blockNumber: block, gasPrice: fee.gasPrice?.toString() ?? null };
    if (opts.address) { const bal = await provider.getBalance(opts.address); out.address = opts.address; out.balanceWei = bal.toString(); out.balance = formatEther(bal); }
    return out;
  } finally { provider.destroy(); }
}

/**
 * Compile and deploy one contract. Returns the deployment record.
 *   file | source      the Solidity to compile
 *   contract           name, when the file has several
 *   args               constructor arguments (array)
 *   network, rpc, chainId   see resolveNetwork (default: Autheo testnet)
 *   privateKey         optional; otherwise AUTHEO_PRIVATE_KEY or a hidden prompt
 *   dryRun             compile and estimate gas only; nothing is signed or sent
 *   confirmations      blocks to wait for (default 1)
 *   save               folder for deployments/<network>.json (default ./deployments); false to skip
 *   allowMainnet       must be true to deploy to anything that is not the testnet preset
 */
export async function deployContract(opts = {}) {
  const network = resolveNetwork(opts);
  if (!network.testnet && !opts.allowMainnet) {
    throw new Error(`${network.name} is not the Autheo testnet preset. This tool only deploys there unless you pass --yes to confirm a real-money network.`);
  }
  const compiled = compile({ file: opts.file, source: opts.source, evmVersion: opts.evmVersion });
  const [name, c] = pickContract(compiled, opts.contract);
  const args = opts.args || [];

  const provider = new JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true });
  try {
    const reported = Number(BigInt(await provider.send('eth_chainId', [])));
    if (reported !== network.chainId) throw new Error(`The RPC answered chain id ${reported}, but ${network.name} is ${network.chainId}. Refusing to continue.`);

    const iface = new Interface(c.abi);
    const ctor = iface.deploy;
    if (ctor.inputs.length !== args.length) {
      throw new Error(`${name}'s constructor takes ${ctor.inputs.length} argument(s) (${ctor.inputs.map((i) => `${i.type} ${i.name}`).join(', ') || 'none'}); got ${args.length}. Pass them with --args '[...]'.`);
    }

    const dry = Boolean(opts.dryRun);
    const wallet = walletFromKey(opts.privateKey || (opts.env || process.env).AUTHEO_PRIVATE_KEY || (dry ? dryKey() : await getPrivateKey(opts.env)), provider);
    const factory = new ContractFactory(c.abi, c.bytecode, wallet);
    const tx = await factory.getDeployTransaction(...args);
    const gas = await provider.estimateGas({ ...tx, from: wallet.address });
    const fee = await provider.getFeeData();
    const unit = fee.maxFeePerGas ?? fee.gasPrice ?? 0n;
    const estimate = { gas: gas.toString(), costWei: (gas * unit).toString(), cost: formatEther(gas * unit) };

    const base = { network: { name: network.name, chainId: network.chainId, rpcUrl: network.rpcUrl }, contract: name, source: c.source, compiler: compiled.compiler, deployer: wallet.address, args, estimate };
    if (dry) return { ...base, dryRun: true, deployed: false, warnings: compiled.warnings };

    const balance = await provider.getBalance(wallet.address);
    if (balance < gas * unit) {
      throw new Error(`The deployer ${wallet.address} holds ${formatEther(balance)} ${network.currency}; about ${estimate.cost} is needed.${network.faucet ? ` Get test funds at ${network.faucet}` : ''}`);
    }

    const contract = await factory.deploy(...args);
    const sent = contract.deploymentTransaction();
    const receipt = await sent.wait(opts.confirmations ?? 1);
    const address = await contract.getAddress();
    const code = await provider.getCode(address);
    if (!code || code === '0x') throw new Error(`The transaction ${sent.hash} was mined but no code exists at ${address}.`);

    const record = {
      ...base, dryRun: false, deployed: true, address, txHash: sent.hash, blockNumber: receipt.blockNumber,
      gasUsed: receipt.gasUsed.toString(), deployedAt: new Date().toISOString(),
      links: explorerLinks(network, { address, txHash: sent.hash }), abi: c.abi, warnings: compiled.warnings,
    };
    if (opts.save !== false) record.savedTo = saveRecord(record, network, opts.save || 'deployments');
    return record;
  } finally { provider.destroy(); }
}

// A throwaway address for estimating gas in a dry run, so a dry run never needs a real key.
function dryKey() { return '0x' + '11'.repeat(32); }

export function saveRecord(record, network, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${network.key}-${network.chainId}.json`);
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first deployment */ }
  list.push(record);
  fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n');
  return file;
}
