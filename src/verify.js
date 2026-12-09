import { compile } from './compile.js';

/** Ask the network's Blockscout explorer to verify the source (standard-json input), so the code shows on the explorer.
 *  Best effort: it returns { ok, message } and never throws, because the deployment itself has already succeeded. */
export async function verifySource({ network, address, file, contract, fetchImpl = fetch }) {
  if (!network.explorer) return { ok: false, message: 'This network has no explorer URL configured.' };
  try {
    const compiled = compile({ file });
    const entry = compiled.contracts[contract];
    if (!entry) return { ok: false, message: `No contract ${contract} to verify.` };
    const body = {
      compiler_version: 'v' + compiled.compiler.replace(/\.Emscripten.*$/, '').replace(/^(\d+\.\d+\.\d+)\+commit\.([0-9a-f]+).*$/, '$1+commit.$2'),
      license_type: 'none',
      files: { 'input.json': { name: 'input.json', content: JSON.stringify(compiled.input) } },
    };
    const form = new FormData();
    form.set('compiler_version', body.compiler_version);
    form.set('contract_name', `${entry.source}:${contract}`);
    form.set('license_type', 'none');
    form.set('files[0]', new Blob([JSON.stringify(compiled.input)], { type: 'application/json' }), 'input.json');
    const r = await fetchImpl(`${network.explorer}/api/v2/smart-contracts/${address}/verification/via/standard-input`, { method: 'POST', body: form, signal: AbortSignal.timeout(30000) });
    const text = await r.text();
    return { ok: r.ok, status: r.status, message: r.ok ? 'Verification submitted. It can take a minute to appear on the explorer.' : `The explorer answered ${r.status}: ${text.slice(0, 200)}` };
  } catch (e) {
    return { ok: false, message: `Could not reach the explorer: ${e.message}` };
  }
}
