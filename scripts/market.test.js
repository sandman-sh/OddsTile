import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PmAmmClient } from '@pm-amm/sdk';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { connection, quote, rawAmount, readMarketSwaps, recentTrades, signingClient, swap } from '../src/chain.js';

const wallet = new PublicKey('2hXbVvF6yoPKD7FAtLuTsZjC6Lr8A1MMjE4aD6cRUqb5');
const market = new PublicKey('AMvNsMKitFv9XW2itNvJ4SBtCSpe4iEKzfrX8DfaDX7N');
const program = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const collateralMint = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');

test('market activity and proof both include nested swaps and agree on the market', async (t) => {
  // Instruction bytes from a confirmed 0.1 mUSDC buy on the test market.
  const instruction = { programId: program, accounts: [wallet, market], data: '2j6vnwYDURn8zowBJqPnnuxf42GUyGQnBKm', stackHeight: 2 };
  const record = {
    blockTime: 1,
    transaction: { message: { instructions: [{ programId: PublicKey.default }] } },
    meta: { err: null, innerInstructions: [{ index: 0, instructions: [instruction] }] },
  };
  t.mock.method(connection, 'getSignaturesForAddress', async () => [{ signature: 'fixture', err: null }]);
  t.mock.method(connection, 'getParsedTransaction', async () => record);
  const activity = await recentTrades(market.toBase58());
  assert.deepEqual(activity, readMarketSwaps(record, 'fixture', market));
  assert.equal(activity.length, 1);
  assert.equal(activity[0].direction, 'usdcToNo');
  assert.equal(activity[0].input, 100000);
  assert.deepEqual(readMarketSwaps(record, 'fixture', wallet), []);
});

test('a swap preserves the reviewed minimum and refuses an unacceptable re-quote', async (t) => {
  const now = Math.floor(Date.now() / 1000);
  const integer = (value) => ({ toNumber: () => value });
  const fixed = (value) => (BigInt(value) << 48n).toString();
  const state = { collateralMint, endTs: integer(now + 3600), lastAccrualTs: integer(now),
    winningSide: 0, lZero: fixed(100000), reserveYes: fixed(2400000), reserveNo: fixed(2400000) };
  t.mock.method(PmAmmClient.prototype, 'fetchMarket', async () => state);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ account: { id: wallet.toBase58() } }));
  t.mock.method(connection, 'getGenesisHash', async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
  const sent = t.mock.fn(async () => 'receipt');
  t.mock.method(PmAmmClient, 'fromProvider', () => ({ send: { swap: sent } }));
  const send = (minimum) => swap({ publicKey: wallet }, market.toBase58(), 'no', 'buy', 100000, minimum);
  assert.equal(await send(99999), 'receipt');
  assert.deepEqual(sent.mock.calls[0].arguments, [market, 'usdcToNo', 100000, 99999]);
  await assert.rejects(send(10000000), /price moved/i);
  assert.equal(sent.mock.callCount(), 1);
});


test('a lost RPC response confirms the already signed transaction without a second send', async (t) => {
  const signer = Keypair.generate();
  const owner = signer.publicKey;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ account: { id: owner.toBase58() } }));
  t.mock.method(connection, 'getGenesisHash', async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
  t.mock.method(connection, 'getLatestBlockhash', async () => ({ blockhash: market.toBase58(), lastValidBlockHeight: 100 }));
  const broadcast = t.mock.method(connection, 'sendRawTransaction', async () => { throw new Error('Failed to fetch'); });
  const status = t.mock.method(connection, 'getSignatureStatuses', async () => ({ value: [{ confirmationStatus: 'confirmed', err: null }] }));
  t.mock.method(PmAmmClient, 'fromProvider', (provider) => provider);
  const provider = await signingClient({ publicKey: owner, signTransaction: async (tx) => { tx.partialSign(signer); return tx; } });
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: owner, toPubkey: market, lamports: 1 }));
  const signature = await provider.sendAndConfirm(tx);
  assert.equal(broadcast.mock.callCount(), 1);
  assert.equal(status.mock.calls[0].arguments[0][0], signature);
  assert.ok(tx.verifySignatures());
  assert.match(signature, /^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
});


test('creator buys retain their waived fee and the proof counts only actual transfers', () => {
  const wallets = Array.from({length:12}, () => Keypair.generate().publicKey);
  wallets[0] = wallet; wallets[1] = market; wallets[10] = program;
  const ix = { programId:program, accounts:wallets, data:'2j6vnwYDURn8zowBJqPnnuxf42GUyGQnBKm', stackHeight:1 };
  const transfer = (destination, amount) => ({
    stackHeight:2, programId:TOKEN_PROGRAM_ID, program:'spl-token', parsed:{type:'transfer', info:{source:wallets[6].toBase58(), destination:destination.toBase58(), amount:String(amount)}},
  });
  const trade = {
    transaction:{message:{instructions:[ix]}},
    meta:{err:null, innerInstructions:[{index:0, instructions:[transfer(wallets[5],98000),transfer(wallets[9],1000)]}]},
  };
  assert.deepEqual(readMarketSwaps(trade,'creator-buy',market)[0].settlement,{volume:100000,fee:1000});
  trade.meta.innerInstructions[0].instructions.pop();
  assert.equal(readMarketSwaps(trade,'incomplete',market)[0].settlement,null);
});

test('fees, wallet debit and minimum distinguish a creator trade from a reader trade', () => {
  const now = Math.floor(Date.now() / 1000);
  const integer = (value) => ({ toNumber: () => value });
  const fixed = (value) => (BigInt(value) << 48n).toString();
  const state = { endTs:integer(now + 3600), lastAccrualTs:integer(now), winningSide:0,
    lZero:fixed(100000), reserveYes:fixed(2400000), reserveNo:fixed(2400000) };
  assert.equal(rawAmount('.02'),20000);
  assert.equal(rawAmount('1.2.3'),0);
  const creatorBuy = quote(state,'yes','buy',100000,true);
  assert.equal(creatorBuy.debit,99000);
  assert.equal(creatorBuy.fee,1000);
  const creatorSell = quote(state,'yes','sell',100000,true);
  const standardSell = quote(state,'yes','sell',100000);
  assert.equal(creatorSell.min,standardSell.min);
  assert.ok(creatorSell.out > standardSell.out);
  const switched = quote(state,'no','switch',100000);
  assert.ok(switched.out > 0);
  assert.equal(switched.fee,0);
  assert.equal(quote({...state,resolved:true},'yes','buy',100000),null);
});

test('a wallet cannot alter the reviewed Solana message before broadcast', async (t) => {
  const signer = Keypair.generate();
  const owner = signer.publicKey;
  t.mock.method(globalThis,'fetch',async () => Response.json({ account:{id:owner.toBase58()} }));
  t.mock.method(connection,'getGenesisHash',async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
  t.mock.method(connection,'getLatestBlockhash',async () => ({blockhash:market.toBase58(),lastValidBlockHeight:100}));
  const broadcast = t.mock.method(connection,'sendRawTransaction',async () => 'unexpected');
  t.mock.method(PmAmmClient,'fromProvider',(provider) => provider);
  const provider = await signingClient({publicKey:owner, signTransaction:async (tx) => {
    tx.add(SystemProgram.transfer({fromPubkey:owner,toPubkey:wallet,lamports:3}));
    tx.partialSign(signer);
    return tx;
  }});
  const tx = new Transaction().add(SystemProgram.transfer({fromPubkey:owner,toPubkey:market,lamports:1}));
  await assert.rejects(provider.sendAndConfirm(tx),/different transaction/i);
  assert.equal(broadcast.mock.callCount(),0);
});
