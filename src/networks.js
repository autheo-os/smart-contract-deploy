// Network presets. Values were read from the live testnet (eth_chainId answered 0x5316) and from the Debook project's
// blockchain-config notes. The old testnet (chain id 785) is being retired and is deliberately not listed.
export const NETWORKS = {
  testnet: {
    name: 'Autheo Testnet',
    chainId: 21270,
    rpcUrl: 'https://rpc.testnet.autheo.com',
    currency: 'THEO',
    faucet: 'https://faucet.testnet.autheo.com',
    explorer: 'https://evm-explorer.testnet.autheo.com',
    testnet: true,
  },
};

/** Resolve --network / --rpc / --chain-id (or the AUTHEO_* variables) into one network object.
 *  Anything that is not the testnet preset must give both an RPC URL and a chain id, and is treated as real money. */
export function resolveNetwork({ network, rpc, chainId, env = process.env } = {}) {
  const name = (network || env.AUTHEO_NETWORK || 'testnet').toLowerCase();
  const preset = NETWORKS[name];
  const rpcUrl = rpc || env.AUTHEO_RPC_URL || preset?.rpcUrl;
  const id = Number(chainId || env.AUTHEO_CHAIN_ID || preset?.chainId);
  if (!preset && !(rpc || env.AUTHEO_RPC_URL && (chainId || env.AUTHEO_CHAIN_ID))) {
    throw new Error(`Unknown network "${name}". Use "testnet", or pass --rpc <url> and --chain-id <number> for another network.`);
  }
  if (!rpcUrl || !Number.isInteger(id) || id <= 0) throw new Error('A network needs an RPC URL and a numeric chain id.');
  const u = new URL(rpcUrl);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('The RPC URL must be http(s) without embedded credentials.');
  const isPreset = Boolean(preset) && rpcUrl === preset.rpcUrl && id === preset.chainId;
  return {
    key: isPreset ? name : 'custom',
    name: isPreset ? preset.name : `Custom network (chain ${id})`,
    chainId: id, rpcUrl, currency: isPreset ? preset.currency : 'native token',
    faucet: isPreset ? preset.faucet : null,
    explorer: isPreset ? preset.explorer : (env.AUTHEO_EXPLORER_URL || null),
    testnet: isPreset ? Boolean(preset.testnet) : false,
  };
}
