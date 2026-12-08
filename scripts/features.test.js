import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { PublicKey } from '@solana/web3.js';
import { featuresMiddleware } from '../server/features.js';

test('publisher attribution requires the market authority and one tagged, signed swap', async (t) => {
  const owner = keypair();
  const editor = keypair();
  const market = address();
  const program = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
  const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  const mint = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
  const data = Buffer.alloc(443);
  Buffer.from('dbbed53700e3c69a', 'hex').copy(data);
  owner.key.toBuffer().copy(data, 8);
  mint.toBuffer().copy(data, 48);
  let source;
  let tagged = false;
  const signature = '2'.repeat(88);
  const connection = {
    getGenesisHash: async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
    getAccountInfo: async (key) => key.equals(market) ? { owner: program, data } : null,
    getParsedTransaction: async () => ({
      meta: {err:null},
      transaction: {message: {
        accountKeys: [{pubkey:editor.key, signer:true}],
        instructions: [{programId:program, accounts:[editor.key, market], data:'2j6vnwYDURn8zowBJqPnnuxf42GUyGQnBKm'},
          ...(tagged ? [{programId:memo, parsed:'OddsTile/Source/1:'+source}] : [])],
      }},
    }),
  };
  const { request } = await testServer(t, connection);
  assert.equal((await request('sources', editor, {market:market.toBase58(), label:'Issue'})).status,403);
  const created = await request('sources', owner, {market:market.toBase58(), label:'Issue'});
  assert.equal(created.status,201);
  source = (await created.json()).id;
  const visit = { id:source, market:market.toBase58(), event:'view', visit:'123e4567-e89b-12d3-a456-426614174000' };
  await request('visit', null, visit); await request('visit', null, visit);
  const item = { id:source, market:market.toBase58(), signature };
  assert.equal((await request('attribute', editor, item)).status,400);
  tagged = true;
  assert.equal((await request('attribute', editor, item)).status,200);
  assert.equal((await request('attribute', editor, item)).status,200);
  const rows = await (await request('sources', owner)).json();
  assert.deepEqual(rows.sources.map(r=>[r.views,r.swaps,r.wallets]),[[1,1,1]]);
});

test('editor approval is tied to one proposal and alert state is scoped to the wallet', async (t) => {
  const owner = keypair();
  const editor = keypair();
  const market = address().toBase58();
  const data = Buffer.alloc(443);
  Buffer.from('dbbed53700e3c69a', 'hex').copy(data);
  owner.key.toBuffer().copy(data, 8);
  new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ').toBuffer().copy(data, 48);
  const { request } = await testServer(t, {
    getGenesisHash: async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
    getAccountInfo: async () => ({ owner:new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y'), data }),
  });
  const proposal = { market, action:'propose', editor:editor.key.toBase58(), side:'yes', url:'https://example.org/source', explanation:'The result was confirmed.' };
  assert.equal((await request('reviews', owner, proposal)).status,200);
  const { reviews:[first] } = await (await request('reviews', editor)).json();
  const approval = { market, action:'approve', id:first.id, signature:sign(null, Buffer.from(first.message), editor.secret).toString('base64') };
  assert.equal((await request('reviews', owner, approval)).status,409);
  assert.equal((await request('reviews', editor, approval)).status,200);
  await request('reviews', owner, { ...proposal, explanation:'Updated evidence.' });
  assert.equal((await request('reviews', editor, approval)).status,409);
  await request('follows', editor, {market, action:'follow'});
  await request('follows', editor, {market, action:'read', stage:2});
  assert.deepEqual((await (await request('follows', owner)).json()).follows, []);
  assert.deepEqual((await (await request('follows', editor)).json()).follows, [{market, read_stage:2}]);
});

function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { key:new PublicKey(publicKey.export({format:'der', type:'spki'}).subarray(-32)), secret:privateKey };
}

function address() { return keypair().key; }

async function testServer(t, connection) {
  const handler = featuresMiddleware({ database:':memory:', connection, identity:req=>req.headers.wallet ? {id:req.headers.wallet} : null });
  const server = createServer((req,res) => handler(req,res,() => res.writeHead(404).end()));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { request(route, user, input) {
    return fetch(origin+'/api/features/'+route, {
      headers:{origin, 'Content-Type':'application/json', ...(user ? {wallet:user.key.toBase58()} : {})},
      ...(input ? {method:'POST', body:JSON.stringify(input)} : {}),
    });
  } };
}
