import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { PublicKey } from '@solana/web3.js';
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
