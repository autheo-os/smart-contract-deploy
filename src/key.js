import { Wallet } from 'ethers';

/** The deployer key comes from AUTHEO_PRIVATE_KEY, or a hidden prompt on a terminal. It is never read from a file or an
 *  argument, never logged, and never written to the deployment record. */
export function normalizeKey(raw) {
  const k = String(raw || '').trim();
  const hex = k.startsWith('0x') ? k : '0x' + k;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new Error('The private key must be 64 hex characters (with or without 0x).');
  return hex;
}

export function walletFromKey(raw, provider) {
  return new Wallet(normalizeKey(raw), provider);
}

/** Read a line from the terminal without echoing it. */
export function promptHidden(question, { input = process.stdin, output = process.stderr } = {}) {
  return new Promise((resolve, reject) => {
    if (!input.isTTY) return reject(new Error('No private key: set AUTHEO_PRIVATE_KEY, or run in a terminal to be asked for it.'));
    output.write(question);
    let buf = '';
    input.setRawMode(true); input.resume(); input.setEncoding('utf8');
    const done = (err) => { input.setRawMode(false); input.pause(); input.removeListener('data', onData); output.write('\n'); err ? reject(err) : resolve(buf); };
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') return done();
        if (c === '\u0003') return done(new Error('Cancelled.'));
        if (c === '\u007f' || c === '\b') buf = buf.slice(0, -1); else buf += c;
      }
    };
    input.on('data', onData);
  });
}

export async function getPrivateKey(env = process.env) {
  if (env.AUTHEO_PRIVATE_KEY) return normalizeKey(env.AUTHEO_PRIVATE_KEY);
  return normalizeKey(await promptHidden('Testnet deployer private key (hidden): '));
}
