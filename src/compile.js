import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

/** Compile Solidity source with the bundled solc (no network, no Docker). Imports are resolved from the file's folder,
 *  then from node_modules (for example @openzeppelin/contracts). Returns { contracts: { Name: { abi, bytecode, ... } }, warnings }. */
export function compile({ file, source, optimizer = true, runs = 200, evmVersion } = {}) {
  const solc = require('solc');
  let name, text, baseDir;
  if (file) { name = path.basename(file); text = fs.readFileSync(file, 'utf8'); baseDir = path.dirname(path.resolve(file)); }
  else if (source) { name = 'Contract.sol'; text = source; baseDir = process.cwd(); }
  else throw new Error('compile needs a file or source.');

  const settings = { optimizer: { enabled: optimizer, runs }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'metadata'] } } };
  if (evmVersion) settings.evmVersion = evmVersion;
  const input = { language: 'Solidity', sources: { [name]: { content: text } }, settings };

  const findImport = (p) => {
    const tries = [path.resolve(baseDir, p)];
    try { tries.push(require.resolve(p, { paths: [baseDir, process.cwd()] })); } catch { /* not a package path */ }
    for (const t of tries) if (fs.existsSync(t) && fs.statSync(t).isFile()) return { contents: fs.readFileSync(t, 'utf8') };
    return { error: `File not found: ${p}` };
  };

  const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImport }));
  const errors = (out.errors || []).filter((e) => e.severity === 'error');
  const warnings = (out.errors || []).filter((e) => e.severity !== 'error').map((e) => e.formattedMessage);
  if (errors.length) throw new Error('Compile failed:\n' + errors.map((e) => e.formattedMessage).join('\n'));

  const contracts = {};
  for (const [src, byName] of Object.entries(out.contracts || {})) {
    for (const [cname, c] of Object.entries(byName)) {
      const bytecode = c.evm?.bytecode?.object || '';
      contracts[cname] = { source: src, abi: c.abi, bytecode: bytecode ? '0x' + bytecode : '', abstract: !bytecode, metadata: c.metadata };
    }
  }
  return { contracts, warnings, compiler: solc.version(), input };
}

/** Pick the contract to deploy: the named one, or the only deployable one. */
export function pickContract(result, wanted) {
  const deployable = Object.entries(result.contracts).filter(([, c]) => !c.abstract);
  if (wanted) {
    const c = result.contracts[wanted];
    if (!c) throw new Error(`No contract named ${wanted}. Found: ${Object.keys(result.contracts).join(', ') || 'none'}.`);
    if (c.abstract) throw new Error(`${wanted} is abstract or an interface and cannot be deployed.`);
    return [wanted, c];
  }
  if (deployable.length === 1) return deployable[0];
  if (!deployable.length) throw new Error('Nothing deployable in this file (only interfaces or abstract contracts).');
  throw new Error(`The file has several contracts (${deployable.map(([n]) => n).join(', ')}). Choose one with --contract <Name>.`);
}
