import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { resolve } from 'node:path';
import { PublicKey } from '@solana/web3.js';
import { prepareDatabase } from './database.js';

const lifetime = 7 * 24 * 60 * 60;
const cookieName = 'oddstile_session';
const loginWindow = 15 * 60 * 1000;
const nonceAge = 5 * 60;
const hashToken = (value) => createHash('sha256').update(value).digest('hex');

export function httpError(status, message) { return Object.assign(new Error(message), { status }); }

export function requestOrigin(request, configured) {
  if (configured) return new URL(configured).origin;
  const protocol = request.socket.encrypted || process.env.VERCEL === '1' ? 'https' : 'http';
  return `${protocol}://${request.headers.host}`;
}

export function clientAddress(request) {
  const forwarded = process.env.VERCEL === '1' && request.headers['x-vercel-forwarded-for'];
  return (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) || request.socket.remoteAddress || 'unknown';
}

export function reply(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(body));
}

function sessionToken(request, name = cookieName) {
  const token = request.headers.cookie?.split(';').map((entry) => entry.trim()).find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
  return token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? hashToken(token) : null;
}

export async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') throw httpError(415, 'This request needs a JSON body.');
  if (Number(request.headers['content-length']) > 4096) throw httpError(413, 'Request is too large.');
  const data = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 4096) throw httpError(413, 'Request is too large.');
    data.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(data).toString('utf8')); }
  catch { throw httpError(400, 'This request contains invalid JSON.'); }
}

function walletKey(address) {
  try {
    const key = new PublicKey(address);
    if (key.toBase58() === address && PublicKey.isOnCurve(key.toBytes())) return key.toBuffer();
  } catch { /* Invalid wallet address. */ }
  throw httpError(400, 'Choose a Solana signing wallet.');
}

export function verifyWalletSignature(address, message, encoded) {
  const signature = typeof encoded === 'string' ? Buffer.from(encoded, 'base64') : null;
  if (signature?.length !== 64) return false;
  const publicKey = createPublicKey({ format: 'der', type: 'spki', key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), walletKey(address)]) });
  return verify(null, Buffer.from(message), publicKey, signature);
}

export function authMiddleware({ database = process.env.ODDSTILE_AUTH_DB || resolve('.data', 'accounts.sqlite'), connect, publicOrigin = process.env.ODDSTILE_ORIGIN } = {}) {
  const query = prepareDatabase(database, connect, `
    CREATE TABLE IF NOT EXISTS wallet_sessions (
      hash TEXT PRIMARY KEY, address TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_nonces (
      hash TEXT PRIMARY KEY, address TEXT NOT NULL, origin TEXT NOT NULL,
      message TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  const attempts = new Map();
  const getSession = query('SELECT address AS id FROM wallet_sessions WHERE hash = ? AND expires_at > ?');
  const addSession = query('INSERT INTO wallet_sessions VALUES (?, ?, ?)');
  const deleteSession = query('DELETE FROM wallet_sessions WHERE hash = ?');
  const deleteExpired = query('DELETE FROM wallet_sessions WHERE expires_at <= ?');
  const addNonce = query('INSERT INTO wallet_nonces VALUES (?, ?, ?, ?, ?)');
  const takeNonce = query('DELETE FROM wallet_nonces WHERE hash = ? AND expires_at > ? RETURNING *');
  const clearNonces = query('DELETE FROM wallet_nonces WHERE expires_at <= ?');

  function limitAttempts(ip) {
    const now = Date.now();
    for (const [address, entry] of attempts) if (entry.until <= now) attempts.delete(address);
    const previous = attempts.get(ip);
    if (previous?.count >= 20 || (!previous && attempts.size >= 4096)) throw httpError(429, 'Too many sign-in attempts. Try again in a few minutes.');
    attempts.set(ip, { count: (previous?.count || 0) + 1, until: previous?.until || now + loginWindow });
  }

  function cookie(request, token, age, name = cookieName) {
    const secure = requestOrigin(request, publicOrigin).startsWith('https:');
    return `${name}=${token}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  }

  async function beginSession(request, response, account) {
    const oldSession = sessionToken(request);
    const token = randomBytes(32).toString('base64url');
    await deleteExpired.run(Date.now());
    await addSession.run(hashToken(token), account.id, Date.now() + lifetime * 1000);
    if (oldSession) await deleteSession.run(oldSession);
    response.setHeader('Set-Cookie', cookie(request, token, lifetime));
  }

  async function handle(request, response, route) {
    const method = request.method;
    const hash = sessionToken(request);
    if (route === 'session' && method === 'GET') {
      const account = hash && await getSession.get(hash, Date.now());
      if (!account) throw httpError(401, 'Sign in to open OddsTile.');
      return reply(response, 200, { account });
    }
    if (!['nonce', 'verify', 'logout'].includes(route)) throw httpError(404, 'Account endpoint unavailable.');
    if (method !== 'POST') throw httpError(405, 'Use POST for this account action.');
    const origin = requestOrigin(request, publicOrigin);
    if (request.headers.origin !== origin) throw httpError(403, 'Open OddsTile in its own tab and try again.');
    if (route === 'logout') {
      if (hash) await deleteSession.run(hash);
      response.setHeader('Set-Cookie', cookie(request, '', 0));
      return reply(response, 200, { account: null });
    }
    limitAttempts(clientAddress(request));
    const body = await readBody(request);
    walletKey(body?.address);
    const nonceCookie = 'oddstile_nonce';
    if (route === 'nonce') {
      const token = randomBytes(32).toString('base64url');
      const nonce = randomBytes(16).toString('hex');
      const issued = Date.now();
      const expires = issued + nonceAge * 1000;
      const message = `${new URL(origin).host} wants you to sign in with your Solana account:\n${body.address}\n\nSign in to OddsTile.\n\nURI: ${origin}\nVersion: 1\nChain ID: devnet\nNonce: ${nonce}\nIssued At: ${new Date(issued).toISOString()}\nExpiration Time: ${new Date(expires).toISOString()}`;
      await clearNonces.run(issued);
      await addNonce.run(hashToken(token), body.address, origin, message, expires);
      response.setHeader('Set-Cookie', cookie(request, token, nonceAge, nonceCookie));
      return reply(response, 200, { message });
    }
    const nonceHash = sessionToken(request, nonceCookie);
    const nonce = nonceHash && await takeNonce.get(nonceHash, Date.now());
    if (!nonce || nonce.address !== body.address || nonce.origin !== origin)
      throw httpError(401, 'Request a fresh wallet signature to sign in.');
    if (!verifyWalletSignature(body.address, nonce.message, body.signature))
      throw httpError(401, 'The wallet signature could not be verified.');
    const account = { id: body.address };
    await beginSession(request, response, account);
    response.setHeader('Set-Cookie', [response.getHeader('Set-Cookie'), cookie(request, '', 0, nonceCookie)]);
    reply(response, 200, { account });
  }

  const middleware = (request, response, next) => {
    const match = /^\/api\/auth\/([^/?]+)(?:\?.*)?$/.exec(request.url || '');
    if (!match) return next();
    return handle(request, response, match[1]).catch((error) => {
      if (!error.status) console.error('OddsTile account request failed:', error.code || error.name);
      if (!response.headersSent) reply(response, error.status || 500, { error: error.status ? error.message : 'The account service is temporarily unavailable.' });
    });
  };
  middleware.identity = (request) => {
    const hash = sessionToken(request);
    return hash ? getSession.get(hash, Date.now()) : null;
  };
  middleware.authenticated = async (request) => Boolean(await middleware.identity(request));
  return middleware;
}
