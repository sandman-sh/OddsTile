const devnet = 'https://api.devnet.solana.com';
const genesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const readers = new Set(['getTokenAccountsByOwner', 'getProgramAccounts', 'getAccountInfo', 'getMultipleAccounts', 'getTransaction', 'getSignaturesForAddress', 'getLatestBlockhash', 'getSignatureStatuses', 'getBlockHeight', 'getGenesisHash']);

function respond(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(value));
}

async function read(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 64_000) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export function rpcMiddleware({ authenticated, origin = process.env.ODDSTILE_ORIGIN, endpoint = process.env.ODDSTILE_DEVNET_RPC, provider = process.env.ODDSTILE_RPC_PROVIDER } = {}) {
  const rpcUrl = new URL(endpoint || devnet);
  if (rpcUrl.protocol !== 'https:') throw new Error('ODDSTILE_DEVNET_RPC must use HTTPS.');
  const selected = !endpoint ? 'Public Solana' : ({ helius: 'Helius', orbitflare: 'OrbitFlare' }[provider] || 'Custom devnet RPC');
  const siteOrigin = origin ? new URL(origin).origin : null;
  const quotas = new Map();
  let check;

  async function forward(body) {
    const upstream = await fetch(rpcUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(14_000),
    });
    return { status: upstream.status, result: upstream.ok ? await upstream.json() : null };
  }

  function verifyCluster() {
    check ??= forward({ jsonrpc: '2.0', id: 'cluster', method: 'getGenesisHash' }).then(({ result }) => {
      if (result?.result !== genesis) throw new Error('The configured RPC did not return the devnet genesis hash.');
      return true;
    }).catch((error) => { check = undefined; throw error; });
    return check;
  }

  function limited(ip, cost) {
    const now = Date.now();
    for (const [key, entry] of quotas) if (now > entry.until) quotas.delete(key);
    const current = quotas.get(ip);
    if ((current?.used || 0) + cost > 120 || (!current && quotas.size >= 2048)) return true;
    quotas.set(ip, { used: (current?.used || 0) + cost, until: current?.until || now + 60_000 });
    return false;
  }

  function valid(call) {
    if (!call || call.jsonrpc !== '2.0' || !['string', 'number'].includes(typeof call.id) || String(call.id).length > 100) return false;
    if (call.method === 'sendTransaction') return Array.isArray(call.params) && typeof call.params[0] === 'string' && call.params[0].length <= 2000;
    if (!readers.has(call.method)) return false;
    if (call.method === 'getSignaturesForAddress') return (call.params?.[1]?.limit ?? 100) <= 100;
    if (call.method === 'getTokenAccountsByOwner') {
      const [owner, filter, options] = Array.isArray(call.params) ? call.params : [];
      return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner || '') && filter?.programId === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
        && !filter.mint && options?.encoding === 'jsonParsed';
    }
    if (call.method === 'getProgramAccounts') {
      const [program, options] = Array.isArray(call.params) ? call.params : [];
      const filters = options?.filters;
      return program === 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y'
        && options?.dataSlice?.offset === 0 && options.dataSlice.length === 0 && Array.isArray(filters)
        && filters.length === 3 && filters[0]?.memcmp?.bytes === 'dkokXHR3DTw' && filters[0].memcmp.offset === 0
        && filters[1]?.memcmp?.offset === 8 && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(filters[1].memcmp.bytes)
        && filters[2]?.memcmp?.offset === 48 && filters[2].memcmp.bytes === '3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ';
    }
    if (call.method === 'getMultipleAccounts') return Array.isArray(call.params?.[0]) && call.params[0].length <= 50;
    return true;
  }

  async function handle(request, response, pathname) {
    if (pathname === '/api/solana/status' && request.method === 'GET') {
      await verifyCluster();
      return respond(response, 200, { provider: selected, cluster: 'devnet' });
    }
    if (pathname !== '/api/solana' || request.method !== 'POST') return respond(response, 405, { error: 'Unsupported RPC request.' });
    const inbound = request.headers.origin;
    const expected = siteOrigin || `${request.socket.encrypted ? 'https' : 'http'}://${request.headers.host}`;
    if (inbound && inbound !== expected) return respond(response, 403, { error: 'This RPC is for OddsTile pages.' });
    const payload = await read(request);
    const batch = Array.isArray(payload) ? payload : [payload];
    if (!batch.length || batch.length > 12 || !batch.every(valid)) return respond(response, 400, { error: 'Unsupported or oversized RPC request.' });
    if (batch.some((call) => call.method === 'sendTransaction') && (batch.length !== 1 || inbound !== expected || !authenticated?.(request))) {
      return respond(response, 401, { error: 'Sign in to submit a transaction.' });
    }
    if (limited(request.socket.remoteAddress || 'unknown', batch.length)) return respond(response, 429, { error: 'OddsTile RPC rate limit reached.' });
    await verifyCluster();
    const calls = batch.map(({ jsonrpc, id, method, params }) => ({ jsonrpc, id, method, params }));
    const { status, result } = await forward(Array.isArray(payload) ? calls : calls[0]);
    if (!result) return respond(response, status === 429 ? 429 : 502, { error: 'The upstream devnet RPC is unavailable.' });
    // Provider gateway responses can contain request URLs. Keep only standard RPC error fields.
    const safe = (entry) => entry?.error ? {
      jsonrpc: entry.jsonrpc, id: entry.id,
      error: {
        code: entry.error.code,
        message: String(entry.error.message || 'Devnet RPC error').replace(/https?:\/\/[^\s]+/g, '[RPC URL]'),
        ...(Array.isArray(entry.error.data?.logs) ? { data: { err: entry.error.data.err, logs: entry.error.data.logs } } : {}),
      },
    } : entry;
    return respond(response, 200, Array.isArray(result) ? result.map(safe) : safe(result));
  }

  return (request, response, next) => {
    const pathname = (request.url || '').split('?')[0];
    if (!['/api/solana', '/api/solana/status'].includes(pathname)) return next();
    handle(request, response, pathname).catch(() => {
      if (!response.headersSent) respond(response, 502, { error: 'The devnet RPC could not be reached or verified.' });
    });
  };
}
