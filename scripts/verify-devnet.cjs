const { AnchorProvider, Wallet } = require('@anchor-lang/core');
const { PmAmmClient, randomU48 } = require('@pm-amm/sdk');
const { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction } = require('@solana/web3.js');
const { getAssociatedTokenAddressSync } = require('@solana/spl-token');
const { setTimeout: delay } = require('node:timers/promises');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const rpc = process.env.ODDSTILE_DEVNET_RPC || 'https://api.devnet.solana.com';
const program = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const mint = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const connection = new Connection(rpc, { commitment: 'confirmed', confirmTransactionInitialTimeout: 45000 });
const showcase = process.argv.includes('--showcase');
const rpcFaucet = process.argv.includes('--rpc-faucet');

function loadWallet(role) {
  mkdirSync('.verify', { recursive: true });
  const filename = `.verify/${role}.json`;
  try { return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(filename, 'utf8')))); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const wallet = Keypair.generate();
    writeFileSync(filename, JSON.stringify([...wallet.secretKey]), { mode: 0o600 });
    return wallet;
  }
}

async function fund(wallet, role) {
  const [sol, token] = await Promise.all([
    connection.getBalance(wallet.publicKey),
    connection.getParsedAccountInfo(getAssociatedTokenAddressSync(mint, wallet.publicKey)),
  ]);
  const required = role === 'player' ? 2_000_000 : 50_000_000;
  if (Number(token.value?.data.parsed?.info?.tokenAmount?.amount || 0) >= required) return sol;
  const result = await fetch('https://pm-amm-devnet.vercel.app/api/faucet', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet: wallet.publicKey.toBase58(), ...(role === 'player' ? { role } : {}) }),
  });
  const data = await result.json();
  if (!result.ok) throw new Error(`Faucet ${result.status}: ${data.error}. Wallet ${wallet.publicKey}`);
  console.log('Faucet', role, data.signature);
  for (let attempt = 0; attempt < 20; attempt++) {
    const [status] = (await connection.getSignatureStatuses([data.signature])).value;
    if (status?.err) throw new Error(`Faucet transaction failed: ${data.signature}`);
    if (['confirmed', 'finalized'].includes(status?.confirmationStatus)) return connection.getBalance(wallet.publicKey);
    await delay(1100);
  }
  throw new Error(`Check faucet receipt ${data.signature} before retrying.`);
}

function clientFor(wallet) {
  return PmAmmClient.fromProvider(new AnchorProvider(connection, new Wallet(wallet), {
    commitment: 'confirmed', preflightCommitment: 'confirmed',
  }), program, mint);
}

async function main() {
  const authority = loadWallet('creator');
  const trader = loadWallet('player');
  const genesis = await connection.getGenesisHash();
  if (genesis !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw new Error('The configured RPC is not on Solana devnet.');
  console.log('Solana devnet confirmed.');
  let creatorSol = await fund(authority, 'creator');
  if (creatorSol < 60e6 && rpcFaucet) {
    if (!process.env.ODDSTILE_DEVNET_RPC) throw new Error('The RPC faucet requires your private provider devnet URL in .env.');
    const airdrop = await connection.requestAirdrop(authority.publicKey, 1_000_000_000);
    console.log('Provider devnet SOL faucet receipt', airdrop);
    for (let attempt = 0; creatorSol < 60e6 && attempt < 15; attempt++) {
      await delay(1200);
      creatorSol = await connection.getBalance(authority.publicKey);
    }
  }
  if (creatorSol < 60e6) throw new Error(`Send at least 0.1 devnet SOL to ${authority.publicKey} using https://faucet.solana.com/ then retry.`);
  const playerSol = await fund(trader, 'player');
  const creator = clientFor(authority);
  const player = clientFor(trader);
  if (playerSol < 6e6) {
    const transfer = await creator.sendIxs([SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: trader.publicKey, lamports: 10_000_000 })]);
    console.log('Funded test trader', transfer);
  }
  const marketId = randomU48();
  const address = creator.marketPda(marketId);
  const endTs = Math.floor(Date.now() / 1000) + (showcase ? 60 * 60 * 24 * 5 : 326);
  const name = showcase ? 'Will SOL touch $100 before trading closes?' : 'Did the OddsTile verification trade confirm?';
  const rules = showcase ? 'YES if SOL/USD reaches $100 between market creation and the closing time, based on the highest CoinGecko SOL/USD hourly observation. Otherwise NO.' : 'YES if the verification trade confirms on Solana devnet before this market closes. Otherwise NO.';
  const initialize = await creator.ix.initializeMarket({ authority: authority.publicKey, marketId, endTs, name, initialPriceBps: showcase ? 6300 : 5000, collateralMint: mint });
  const [directory] = PublicKey.findProgramAddressSync([Buffer.from('oddstile-directory-v1')], program);
  initialize.keys.push({ pubkey: directory, isWritable: false, isSigner: false });
  const signature = await creator.sendIxs([
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    initialize,
    await creator.ix.depositLiquidity({ signer: authority.publicKey, market: address, amount: 50_000_000, collateralMint: mint }),
    new TransactionInstruction({ programId: memo, keys: [], data: Buffer.from(`OddsTile/1:${JSON.stringify({ rules, category: showcase ? 'Crypto' : 'Technology' })}`) }),
  ]);
  console.log('Market', address.toBase58(), 'created', signature);
  console.log(`Proof route /#/proof/${address.toBase58()}/${signature}`);
  const market = await player.fetchMarket(address);
  assert.equal(market.authority.toBase58(), authority.publicKey.toBase58());
  await delay(2000);
  const trade = await player.send.swap(address, 'usdcToYes', 2_000_000, 1_000_000);
  console.log('Buy YES', trade);
  const traderAta = getAssociatedTokenAddressSync(creator.yesMint(address), trader.publicKey);
  assert.ok(Number((await connection.getTokenAccountBalance(traderAta)).value.amount) > 0);
  if (showcase) {
    writeFileSync('src/showcase.json', JSON.stringify({ address: address.toBase58(), signature }, null, 2) + '\n');
    return;
  }
  const existingSell = await player.send.swap(address, 'yesToUsdc', 100_000, 1_000);
  console.log('Sell YES', existingSell);
  await delay(Math.max(0, endTs * 1000 - Date.now()) + 5000);
  const resolve = await creator.send.resolveMarket(address, 'yes');
  console.log('Resolve YES', resolve);
  const collateral = getAssociatedTokenAddressSync(mint, trader.publicKey);
  const before = BigInt((await connection.getTokenAccountBalance(collateral)).value.amount);
  const winning = BigInt((await connection.getTokenAccountBalance(traderAta)).value.amount);
  assert.ok(winning > 0n);
  const claim = await player.send.claimWinnings(address);
  assert.equal(BigInt((await connection.getTokenAccountBalance(collateral)).value.amount) - before, winning);
  console.log('Claim', claim);
  assert.equal((await player.fetchMarket(address)).winningSide, 1);
  const remainingTokenAccount = await connection.getAccountInfo(traderAta);
  if (remainingTokenAccount) assert.equal((await connection.getTokenAccountBalance(traderAta)).value.amount, '0');
  console.log('Verified create, buy, sell, resolve and redeem on Solana devnet.');
}

main().catch((error) => {
  console.error(String(error.message || error).replace(/https?:\/\/\S*\?\S+/g, '[private RPC URL]'));
  process.exitCode = 1;
});
