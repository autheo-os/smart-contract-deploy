// Tests run against a real in-process EVM (ganache, chain id 1337 passed as a custom network), so deployment, receipts,
// contract calls, the balance guard and the key rules are exercised for real. LIVE=1 adds read-only checks of the Autheo testnet.
// Nothing here sends a transaction to the real testnet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ganache from 'ganache';
import { Contract, JsonRpcProvider, Wallet } from 'ethers';
import { checkNetwork, compile, deployContract, parseArgs, pickContract, resolveNetwork, normalizeKey } from '../src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEY = '0x' + 'ab'.repeat(32);
const PORT = 18545;
const server = ganache.server({ chain: { chainId: 1337 }, logging: { quiet: true }, wallet: { accounts: [{ secretKey: KEY, balance: '0x56BC75E2D63100000' }] } });
await server.listen(PORT);
const rpc = `http://127.0.0.1:${PORT}`;
const net = { rpc, chainId: 1337, allowMainnet: true };

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('FAIL  ' + name + '\n      ' + (e.stack || e).toString().split('\n').slice(0, 14).join('\n      ')); } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scd-'));
// Asynchronous on purpose: the local EVM lives in this process and must keep answering while the CLI runs.
const cli = (args, env = {}) => new Promise((resolve) => execFile(process.execPath, [path.join(root, 'bin/sc-deploy.js'), ...args], { encoding: 'utf8', env: { ...process.env, AUTHEO_PRIVATE_KEY: '', ...env }, cwd: root, timeout: 60000 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr })));

console.log('compile');
await t('compiles a contract and returns abi + bytecode', () => {
  const r = compile({ file: path.join(root, 'contracts/Counter.sol') });
  assert.ok(r.contracts.Counter.bytecode.startsWith('0x6'));
  assert.ok(r.contracts.Counter.abi.some((x) => x.name === 'increment'));
});
await t('reports compile errors with the compiler message', () => {
  assert.throws(() => compile({ source: 'pragma solidity ^0.8.24; contract A { function f() public { x = 1; } }' }), /Compile failed[\s\S]*Undeclared identifier/i);
});
await t('picks the only deployable contract, and demands --contract when there are several', () => {
  const one = compile({ file: path.join(root, 'contracts/Greeter.sol') });
  assert.equal(pickContract(one)[0], 'Greeter');
  const many = compile({ source: 'pragma solidity ^0.8.24; contract A {} contract B {} interface I {}' });
  assert.throws(() => pickContract(many), /several contracts/);
  assert.equal(pickContract(many, 'B')[0], 'B');
  assert.throws(() => pickContract(many, 'I'), /abstract or an interface/);
  assert.throws(() => pickContract(many, 'Nope'), /No contract named Nope/);
});
await t('resolves relative imports', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'Base.sol'), 'pragma solidity ^0.8.24; contract Base { uint public x = 7; }');
  fs.writeFileSync(path.join(d, 'Main.sol'), 'pragma solidity ^0.8.24; import "./Base.sol"; contract Main is Base {}');
  assert.ok(compile({ file: path.join(d, 'Main.sol') }).contracts.Main.bytecode.length > 10);
});

console.log('deploy (local EVM)');
await t('deploys Counter, the code exists, and the contract works', async () => {
  const d = tmp();
  const rec = await deployContract({ file: path.join(root, 'contracts/Counter.sol'), ...net, privateKey: KEY, save: d });
  assert.equal(rec.deployed, true);
  assert.match(rec.address, /^0x[0-9a-fA-F]{40}$/);
  const p = new JsonRpcProvider(rpc, 1337, { staticNetwork: true });
  const c = new Contract(rec.address, rec.abi, new Wallet(KEY, p));
  await (await c.increment()).wait();
  assert.equal(await c.count(), 1n);
  p.destroy();
  const saved = JSON.parse(fs.readFileSync(rec.savedTo, 'utf8'));
  assert.equal(saved.length, 1); assert.equal(saved[0].address, rec.address);
  assert.ok(!JSON.stringify(saved).includes(KEY.slice(2)), 'the key must never be written to the record');
});
await t('passes constructor arguments', async () => {
  const rec = await deployContract({ file: path.join(root, 'contracts/Greeter.sol'), args: ['hello Autheo'], ...net, privateKey: KEY, save: false });
  const p = new JsonRpcProvider(rpc, 1337, { staticNetwork: true });
  assert.equal(await new Contract(rec.address, rec.abi, p).greeting(), 'hello Autheo');
  p.destroy();
});
await t('refuses the wrong number of constructor arguments', async () => {
  await assert.rejects(deployContract({ file: path.join(root, 'contracts/Greeter.sol'), ...net, privateKey: KEY, save: false }), /takes 1 argument/);
});
await t('dry run estimates gas and sends nothing', async () => {
  const p = new JsonRpcProvider(rpc, 1337, { staticNetwork: true });
  const before = await p.getBlockNumber();
  const rec = await deployContract({ file: path.join(root, 'contracts/Counter.sol'), ...net, privateKey: KEY, dryRun: true, save: false });
  assert.equal(rec.deployed, false); assert.ok(Number(rec.estimate.gas) > 50000);
  assert.equal(await p.getBlockNumber(), before);
  p.destroy();
});
await t('stops before sending when the deployer has no funds', async () => {
  await assert.rejects(deployContract({ file: path.join(root, 'contracts/Counter.sol'), ...net, privateKey: '0x' + 'cd'.repeat(32), save: false }), /holds 0\.0|insufficient|needed/i);
});
await t('refuses when the RPC reports a different chain id', async () => {
  await assert.rejects(deployContract({ file: path.join(root, 'contracts/Counter.sol'), rpc, chainId: 21270, allowMainnet: true, privateKey: KEY, save: false }), /chain id 1337, but .*21270/);
});
await t('only the testnet preset deploys without --yes', async () => {
  await assert.rejects(deployContract({ file: path.join(root, 'contracts/Counter.sol'), rpc, chainId: 1337, privateKey: KEY, save: false }), /not the Autheo testnet preset/);
});

console.log('network and key rules');
await t('the testnet preset is chain 21270', () => {
  const n = resolveNetwork({ env: {} });
  assert.equal(n.chainId, 21270); assert.equal(n.testnet, true); assert.match(n.faucet, /faucet\.testnet\.autheo\.com/);
});
await t('an unknown network needs an rpc and a chain id', () => {
  assert.throws(() => resolveNetwork({ network: 'mainnet', env: {} }), /Unknown network/);
  assert.throws(() => resolveNetwork({ rpc: 'ftp://x', chainId: 5, env: {} }), /http\(s\)/);
  assert.throws(() => resolveNetwork({ rpc: 'https://user:pw@x.com', chainId: 5, env: {} }), /credentials/);
  assert.equal(resolveNetwork({ rpc: 'https://x.example', chainId: 5, env: {} }).testnet, false);
});
await t('keys are validated and never accepted as arguments', async () => {
  assert.equal(normalizeKey('ab'.repeat(32)), '0x' + 'ab'.repeat(32));
  assert.throws(() => normalizeKey('0x1234'), /64 hex/);
  const r = await cli(['deploy', 'contracts/Counter.sol', '--key', '0x1']);
  assert.equal(r.status, 1); assert.match(r.stderr, /not accepted as arguments/);
});
await t('constructor args must be a JSON array', () => {
  assert.deepEqual(parseArgs('["a",1]'), ['a', 1]);
  assert.deepEqual(parseArgs(undefined), []);
  assert.throws(() => parseArgs('{"a":1}'), /JSON array/);
  assert.throws(() => parseArgs('hello'), /JSON array/);
});

console.log('command line');
await t('check reports the network and a balance', async () => {
  const r = await cli(['check', '--rpc', rpc, '--chain-id', '1337', '--address', new Wallet(KEY).address]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /chain id\s+1337 \(matches\)/); assert.match(r.stdout, /balance\s+\d+\.\d+ native token/);
});
await t('deploy --json prints a record without the abi or any key', async () => {
  const r = await cli(['deploy', path.join(root, 'contracts/Counter.sol'), '--rpc', rpc, '--chain-id', '1337', '--yes', '--json', '--no-save'], { AUTHEO_PRIVATE_KEY: KEY });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.deployed, true); assert.equal(j.abi, undefined); assert.ok(!r.stdout.includes(KEY.slice(2)));
});
await t('without a key and without a terminal it explains what to do', async () => {
  const r = await cli(['deploy', path.join(root, 'contracts/Counter.sol'), '--no-save']);
  assert.equal(r.status, 1); assert.match(r.stderr, /AUTHEO_PRIVATE_KEY/);
});

if (process.env.LIVE || process.argv.includes('--live')) {
  console.log('live Autheo testnet (read only)');
  await t('the RPC answers chain id 21270', async () => {
    const r = await checkNetwork({});
    assert.equal(r.ok, true); assert.equal(r.reportedChainId, 21270); assert.ok(r.blockNumber > 1_000_000);
  });
  await t('a dry run estimates gas on the real network', async () => {
    const rec = await deployContract({ file: path.join(root, 'contracts/Counter.sol'), dryRun: true, save: false });
    assert.equal(rec.deployed, false); assert.ok(Number(rec.estimate.gas) > 50000);
  });
}

await server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
