import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createClient } from '@libsql/client';
import { PublicKey } from '@solana/web3.js';
import { apiMiddleware } from '../server/api.js';
import { authMiddleware } from '../server/auth.js';

test('wallet sign-in binds one signature to its browser, address and origin', async (t) => {
  const auth = authMiddleware({ database: ':memory:' });
  const server = createServer((req, res) => auth(req, res, () => res.writeHead(404).end()));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const keys = generateKeyPairSync('ed25519');
  const address = new PublicKey(keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)).toBase58();
  const post = (action, body, cookie = '', from = origin) => fetch(`${origin}/api/auth/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin: from, cookie }, body: JSON.stringify(body),
  });
  const session = (cookie) => fetch(origin + '/api/auth/session', { headers: { cookie } });
  const firstCookie = (res) => res.headers.getSetCookie()[0].split(';')[0];

  assert.equal((await session('')).status, 401);
  assert.equal((await post('login', {})).status, 404);
  assert.equal((await post('register', {})).status, 404);
  assert.equal((await post('nonce', { address }, '', 'https://elsewhere.example')).status, 403);
  assert.equal((await post('nonce', { address: 'invalid' })).status, 400);
  const nonce = await post('nonce', { address });
  const { message } = await nonce.json();
  const cookie = firstCookie(nonce);
  assert.ok(message.startsWith(new URL(origin).host + ' wants you to sign in'));
  assert.ok(message.includes('URI: ' + origin));
  assert.match(message, /Nonce: [a-f0-9]{32}/);
  const signature = sign(null, Buffer.from(message), keys.privateKey).toString('base64');
  assert.equal((await post('verify', { address, signature })).status, 401);
  const verified = await post('verify', { address, signature }, cookie);
  assert.equal(verified.status, 200);
  assert.deepEqual(await verified.json(), { account: { id: address } });
  assert.equal((await post('verify', { address, signature }, cookie)).status, 401);
  const login = firstCookie(verified);
  assert.equal((await session(login)).status, 200);
  const next = await post('nonce', { address });
  const differentSigner = generateKeyPairSync('ed25519');
  const wrongSignature = sign(null, Buffer.from((await next.json()).message), differentSigner.privateKey).toString('base64');
  assert.equal((await post('verify', { address, signature: wrongSignature }, firstCookie(next))).status, 401);
  assert.equal((await post('logout', {}, login)).status, 200);
  assert.equal((await session(login)).status, 401);
});

test('wallet sessions and one-time challenges work across separate API instances', async (t) => {
  const database = createClient({ url: 'file::memory:' });
  const origin = 'https://oddstile.example';
  const servers = await Promise.all([0, 1].map(async () => {
    const api = apiMiddleware({ connect: () => database, origin });
    const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  }));
  t.after(async () => {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    database.close();
  });

  const keys = generateKeyPairSync('ed25519');
  const address = new PublicKey(keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)).toBase58();
  const urlFor = (instance, path) => `http://127.0.0.1:${servers[instance].address().port}/api/${path}`;
  const post = (instance, path, data, cookie = '') => fetch(urlFor(instance, path), {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin, cookie }, body: JSON.stringify(data),
  });
  const cookieHeader = (response) => response.headers.getSetCookie()[0].split(';')[0];

  const challenge = await post(0, 'auth/nonce', { address });
  assert.equal(challenge.status, 200);
  assert.match(challenge.headers.getSetCookie()[0], /; HttpOnly; SameSite=Lax; Secure$/);
  const { message } = await challenge.json();
  assert.match(message, /URI: https:\/\/oddstile\.example/);
  const challengeCookie = cookieHeader(challenge);
  const credentials = { address, signature: sign(null, Buffer.from(message), keys.privateKey).toString('base64') };
  const verifications = await Promise.all(servers.map((_, index) => post(index, 'auth/verify', credentials, challengeCookie)));
  assert.deepEqual(verifications.map(({ status }) => status).sort(), [200, 401]);
  const valid = verifications.find(({ ok }) => ok);
  const session = cookieHeader(valid);
  assert.deepEqual(await valid.json(), { account: { id: address } });
  const read = await fetch(urlFor(0, 'auth/session'), { headers: { cookie: session } });
  assert.deepEqual(await read.json(), { account: { id: address } });
  const follows = await fetch(urlFor(1, 'features/follows'), { headers: { cookie: session } });
  assert.deepEqual(await follows.json(), { follows: [] });
  assert.equal((await post(1, 'auth/logout', {}, session)).status, 200);
  assert.equal((await fetch(urlFor(0, 'auth/session'), { headers: { cookie: session } })).status, 401);

  const transaction = { jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: ['transaction'] };
  assert.equal((await post(0, 'solana', transaction, session)).status, 401);
});
