import { AnchorProvider, utils } from '@anchor-lang/core';
import { PmAmmClient, randomU48, SWAP_FEE_BPS } from '@pm-amm/sdk';
import { capitalPhi, i80f48ToNumber, phi } from '@pm-amm/sdk/math';
import { ComputeBudgetProgram, Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, TransactionInstruction } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { requireAccount } from './account.js';

const RPC = typeof location === 'undefined' ? 'https://api.devnet.solana.com' : `${location.origin}/api/solana`;
const PROGRAM = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const MINT = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const PREFIX = 'OddsTile/1:';
const EVIDENCE_PREFIX = 'OddsTile/Settlement/1:';
export const EVIDENCE_LIMIT = 650;
// A read-only reference lets public RPCs discover OddsTile creations by address.
const [DIRECTORY] = PublicKey.findProgramAddressSync([Buffer.from('oddstile-directory-v1')], PROGRAM);
const RECEIPTS_KEY = 'oddstile.receipts.v1';
const TRACKED_KEY = 'oddstile.markets.v1';
export const CATEGORIES = ['Crypto', 'Technology', 'Culture', 'Sports', 'Community'];
export const connection = new Connection(RPC, { commitment: 'confirmed', confirmTransactionInitialTimeout: 45000 });
const reader = PmAmmClient.readOnly(connection, PROGRAM, MINT);
let clusterCheck;
let activeAccount = null;

export function setWalletAccount(account) { activeAccount = account; }
const accountKey = (key, account = activeAccount) => account ? `${key}.${account.id}` : null;

async function requireDevnet() {
  clusterCheck ??= connection.getGenesisHash().then((hash) => {
    if (hash !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw new Error('The configured RPC does not point to Solana devnet.');
  }).catch((error) => { clusterCheck = undefined; throw error; });
  return clusterCheck;
}

function readEntries(key) {
  if (!key) return [];
  try {
    const entries = JSON.parse(localStorage.getItem(key));
    return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry === 'object') : [];
  } catch { return []; }
}

export async function signingClient(wallet, memo, progress) {
  await requireAccount(wallet.publicKey.toBase58());
  await requireDevnet();
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed', preflightCommitment: 'confirmed' });
  provider.sendAndConfirm = async (transaction, signers = [], options = {}) => {
    if (memo) transaction.add(new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from(memo) }));
    const latest = await connection.getLatestBlockhash('confirmed');
    transaction.feePayer ||= wallet.publicKey;
    transaction.recentBlockhash = latest.blockhash;
    if (signers.length) transaction.partialSign(...signers);
    const message = Buffer.from(transaction.serializeMessage());
    progress?.('approval');
    const signed = await wallet.signTransaction(transaction);
    if (!message.equals(Buffer.from(signed.serializeMessage()))) throw new Error('The wallet returned a different transaction. Review the order and try again.');
    await requireAccount(wallet.publicKey.toBase58());
    const bytes = signed.serialize();
    const signature = utils.bytes.bs58.encode(signed.signature);
    try {
      await connection.sendRawTransaction(bytes, {
        preflightCommitment: 'confirmed', skipPreflight: options.skipPreflight ?? false, maxRetries: options.maxRetries,
      });
    } catch (error) {
      // A dropped HTTP response can follow a successful submission. Check the
      // locally signed transaction before the user is asked to send it again.
      if (!/fetch failed|failed to fetch|networkerror|network request failed|timed? ?out|502|503|504/i.test(error.message)) throw error;
    }
    progress?.('confirmation');
    const start = Date.now();
    for (let attempt = 0; Date.now() - start < 48_000; attempt++) {
      const result = await connection.getSignatureStatuses([signature]).catch(() => null);
      const status = result?.value[0];
      if (status?.err) throw new Error(`Transaction failed on devnet. Receipt ${signature}`);
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return signature;
      if (attempt % 5 === 0 && !status) {
        const height = await connection.getBlockHeight('confirmed').catch(() => null);
        if (height && height > latest.lastValidBlockHeight) {
          const final = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true }).catch(() => null))?.value[0];
          if (final?.err) throw new Error(`Transaction failed on devnet. Receipt ${signature}`);
          if (final?.confirmationStatus === 'confirmed' || final?.confirmationStatus === 'finalized') return signature;
          if (!final) break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, result ? 1100 : 2400));
    }
    throw new Error(`The transaction was not confirmed. Receipt ${signature}`);
  };
  return PmAmmClient.fromProvider(provider, PROGRAM, MINT);
}

export async function faucet(wallet, creator = false) {
  await requireAccount(wallet.publicKey.toBase58());
  await requireDevnet();
  const response = await fetch('https://pm-amm-devnet.vercel.app/api/faucet', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet: wallet.publicKey.toBase58(), ...(creator ? {} : { role: 'player' }) }),
  });
  const data = await response.json();
  if (!response.ok || !data.signature) throw new Error(data.error || 'The test faucet is unavailable. Please try again shortly.');
  return confirmFaucetCredit(wallet.publicKey.toBase58(), data.signature);
}

export async function confirmFaucetCredit(address, signature) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const record = await transactionRecord(signature);
    if (record?.meta) {
      if (record.meta.err) throw new Error(`The faucet transaction failed. Receipt ${signature}`);
      const before = record.meta.preTokenBalances || [];
      const credited = record.meta.postTokenBalances?.some((after) => {
        if (after.owner !== address || after.mint !== MINT.toBase58()) return false;
        const previous = before.find((item) => item.accountIndex === after.accountIndex);
        return BigInt(after.uiTokenAmount.amount) > BigInt(previous?.uiTokenAmount.amount || '0');
      });
      if (credited) return signature;
      throw new Error(`The faucet receipt has no test USDC credit for this wallet. Receipt ${signature}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error(`The faucet transfer was not confirmed. Receipt ${signature}`);
}

export async function balances(wallet, market) {
  if (!wallet) return null;
  const owner = wallet.publicKey;
  const mints = [MINT, ...(market ? [market.yesMint, market.noMint] : [])];
  const accounts = await connection.getMultipleParsedAccounts([owner, ...mints.map((mint) => getAssociatedTokenAddressSync(mint, owner))]);
  const [sol, usdc = 0, yes = 0, no = 0] = accounts.value.map((item, index) => index === 0
    ? (item?.lamports || 0) / 1e9 : Number(item?.data?.parsed?.info?.tokenAmount?.amount || 0));
  return { sol, usdc, yes, no };
}

export async function portfolio(publicKey) {
  const data = await connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID }, 'confirmed');
  const amounts = new Map();
  for (const { account, pubkey } of data.value) {
    const token = account.data.parsed.info;
    const balance = Number(token.tokenAmount.amount);
    if (!balance || token.mint === MINT.toBase58()) continue;
    const existing = amounts.get(token.mint) || { total: 0, redeemable: 0 };
    existing.total += balance;
    if (getAssociatedTokenAddressSync(new PublicKey(token.mint), publicKey).equals(pubkey)) existing.redeemable = balance;
    amounts.set(token.mint, existing);
  }
  const mints = [...amounts.keys()];
  const authorities = new Set();
  for (let offset = 0; offset < mints.length; offset += 50) {
    const batch = mints.slice(offset, offset + 50);
    const data = await connection.getMultipleParsedAccounts(batch.map((mint) => new PublicKey(mint)));
    for (const account of data.value) {
      const authority = account?.data?.parsed?.info?.mintAuthority;
      if (authority) authorities.add(authority);
    }
  }
  // Public RPC batches are capped by the gateway. Non-Predict mint authorities
  // commonly belong to other wallets, so discard them before decoding.
  const markets = await getMarketList([...authorities]);
  return Object.entries(markets).flatMap(([address, market]) => {
    if (!market) return [];
    const yes = amounts.get(market.yesMint.toBase58());
    const no = amounts.get(market.noMint.toBase58());
    if (!yes && !no) return [];
    const state = marketState(market);
    const claimable = state.winner === 'yes' ? yes?.redeemable : state.winner === 'no' ? no?.redeemable : 0;
    return [{ address, market, yes: yes?.total || 0, no: no?.total || 0, claimable: claimable || 0, state }];
  });
}

export function trackMarket(ref, account = activeAccount) {
  const key = accountKey(TRACKED_KEY, account);
  if (!key) return;
  const tracked = [ref, ...readEntries(key).filter((item) => item.address !== ref.address)].slice(0, 40);
  try { localStorage.setItem(key, JSON.stringify(tracked)); } catch { /* Storage can be denied in embeds. */ }
}

export function trackedMarkets() { return readEntries(accountKey(TRACKED_KEY)).filter((entry) => typeof entry.address === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(entry.address)); }
export function receipts() { return readEntries(accountKey(RECEIPTS_KEY)).filter((entry) => typeof entry.signature === 'string'); }

export function saveReceipt(label, signature, address, account = activeAccount) {
  const key = accountKey(RECEIPTS_KEY, account);
  const entry = { label, signature, address, time: Date.now() };
  if (key) try { localStorage.setItem(key, JSON.stringify([entry, ...readEntries(key)].slice(0, 70))); } catch { /* Explorer links remain available. */ }
  return entry;
}

export const explorer = (value, kind = 'tx') => `https://explorer.solana.com/${kind}/${encodeURIComponent(value)}?cluster=devnet`;
export const human = (amount) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }).format(amount / 1e6);
export const trimAddress = (value) => value ? `${value.slice(0, 5)}…${value.slice(-4)}` : '';
let chainClock;
let clockRequest;
export function nowSeconds() {
  return chainClock ? chainClock.seconds + Math.floor((performance.now() - chainClock.sample) / 1000) : Math.floor(Date.now() / 1000);
}

export async function syncChainClock() {
  if (chainClock && performance.now() - chainClock.sample < 60_000) return true;
  clockRequest ??= connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY).then((account) => {
    if (!account || account.data.byteLength < 40) return false;
    const view = new DataView(account.data.buffer, account.data.byteOffset, account.data.byteLength);
    const seconds = Number(view.getBigInt64(32, true));
    if (!Number.isSafeInteger(seconds) || seconds < 0) return false;
    chainClock = { seconds, sample: performance.now() };
    return true;
  }).catch(() => false).finally(() => { clockRequest = null; });
  return clockRequest;
}
export const readName = (market) => new TextDecoder().decode(Uint8Array.from(market.name)).split('\0')[0];

export function rawAmount(value) {
  const text = String(value).trim();
  if (!/^(?:\d{1,6}(?:\.\d{0,6})?|\.\d{1,6})$/.test(text)) return 0;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 1e6 + Number(fraction.padEnd(6, '0'));
}

export function marketState(market, now = nowSeconds()) {
  const end = market.endTs.toNumber();
  const lastAccrual = market.lastAccrualTs.toNumber();
  const elapsed = Math.max(now, lastAccrual);
  const lZero = i80f48ToNumber(market.lZero);
  const liquidity = lZero * Math.sqrt(Math.max(end - elapsed, 1));
  const last = lZero * Math.sqrt(Math.max(end - lastAccrual, 1));
  const scale = last ? liquidity / last : 0;
  const x = i80f48ToNumber(market.reserveYes) * scale;
  const y = i80f48ToNumber(market.reserveNo) * scale;
  const winner = market.winningSide === 1 ? 'yes' : market.winningSide === 2 ? 'no' : null;
  const price = winner ? Number(winner === 'yes') : liquidity ? capitalPhi((y - x) / liquidity) : (market.initialPriceBps || 5000) / 10000;
  return { x, y, liquidity, end, expired: elapsed >= end, resolved: Boolean(market.resolved || winner), winner, price };
}

// Curve and time decay follow the MIT licensed Predict pm-AMM helper.
const base = (z) => z * capitalPhi(z) + phi(z);
const clamp = (z) => Math.max(-5.9, Math.min(5.9, z));

function solve(target, increasing) {
  let low = -40;
  let high = 40;
  for (let i = 0; i < 80; i++) {
    const z = (low + high) / 2;
    const v = increasing ? base(z) : base(z) - z;
    if (increasing ? v < target : v > target) low = z;
    else high = z;
  }
  return (low + high) / 2;
}

const directions = {
  buy: { yes: 'usdcToYes', no: 'usdcToNo' },
  sell: { yes: 'yesToUsdc', no: 'noToUsdc' },
  switch: { yes: 'yesToNo', no: 'noToYes' },
};
const feeOf = (amount) => Number(BigInt(amount) * BigInt(SWAP_FEE_BPS) / 10_000n);
const daoCut = (amount) => Math.floor(amount / 2);

export function quote(market, side, mode, input, creator = false) {
  const { x, y, liquidity: L, expired, resolved } = marketState(market);
  const direction = directions[mode]?.[side];
  if (expired || resolved || !direction || !Number.isSafeInteger(input) || input <= 0 || !L) return null;

  const feeIn = mode === 'buy' ? feeOf(input) : 0;
  const amount = input - feeIn;
  const xFromY = (yValue) => yValue - L * solve(yValue / L, true);
  const yFromX = (xValue) => xValue + L * solve(xValue / L, false);
  let gross;
  switch (direction) {
    case 'usdcToYes': gross = amount + x - xFromY(y + amount); break;
    case 'usdcToNo': gross = amount + y - yFromX(x + amount); break;
    case 'yesToUsdc': gross = y - L * base(clamp((y - x - amount) / L)); break;
    case 'noToUsdc': {
      const z = clamp((y - x + amount) / L);
      gross = x - L * (base(z) - z);
      break;
    }
    case 'yesToNo': gross = y - yFromX(x + amount); break;
    case 'noToYes': gross = x - xFromY(y + amount); break;
  }
  gross = Math.max(0, Math.floor(gross));
  if (!Number.isSafeInteger(gross)) return null;
  const feeOut = mode === 'sell' ? feeOf(gross) : 0;
  const protocolOut = gross - feeOut;
  if (!Number.isSafeInteger(protocolOut) || protocolOut < 1) return null;
  const fee = feeIn + feeOut;
  const retained = creator ? fee - daoCut(fee) : 0;
  return {
    out: protocolOut + (mode === 'sell' ? retained : 0), protocolOut,
    debit: input - (mode === 'buy' ? retained : 0),
    min: Math.max(1, Math.floor(protocolOut * .985)), fee: fee - retained,
  };
}

export async function createMarket(wallet, values) {
  const account = activeAccount;
  const client = await signingClient(wallet);
  if (!await syncChainClock()) throw new Error('Could not verify Solana time. Retry before publishing.');
  const marketId = randomU48();
  const market = client.marketPda(marketId);
  const authority = wallet.publicKey;
  const rules = values.rules.trim();
  const category = values.category;
  const data = Buffer.from(`${PREFIX}${JSON.stringify({ rules, category })}`);
  const duration = Number(values.duration);
  const liquidity = rawAmount(values.liquidity);
  const name = values.name.trim();
  if (!name || Buffer.byteLength(name) > 64 || !rules || data.length > 260 || !CATEGORIES.includes(category)) throw new Error('Enter a question and resolution rules within the limits shown.');
  if (!Number.isInteger(duration) || duration < 320 || duration > 30 * 86400 || liquidity < 5e6) throw new Error('Choose a valid duration and at least 5 test USDC in liquidity.');
  const initialize = await client.ix.initializeMarket({ authority, marketId, endTs: nowSeconds() + duration, name, initialPriceBps: 5000, collateralMint: MINT });
  initialize.keys.push({ pubkey: DIRECTORY, isWritable: false, isSigner: false });
  const signature = await client.sendIxs([
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    initialize,
    await client.ix.depositLiquidity({ signer: authority, market, amount: liquidity, collateralMint: MINT }),
    new TransactionInstruction({ programId: MEMO, keys: [], data }),
  ]);
  const ref = { address: market.toBase58(), signature };
  trackMarket(ref, account);
  saveReceipt('Created market', signature, ref.address, account);
  return ref;
}

export async function getMarket(address) {
  let key;
  try { key = new PublicKey(address); } catch { throw new Error('This market address is invalid.'); }
  const market = await reader.fetchMarket(key);
  if (!market || !market.collateralMint.equals(MINT)) throw new Error('This market could not be found on Solana devnet.');
  return market;
}

export async function getMarketList(addresses) {
  const result = {};
  for (let offset = 0; offset < addresses.length; offset += 50) {
    const batch = addresses.slice(offset, offset + 50);
    const accounts = await connection.getMultipleAccountsInfo(batch.map((address) => new PublicKey(address)));
    for (const [index, address] of batch.entries()) {
      const account = accounts[index];
      if (!account?.owner.equals(PROGRAM) || account.data.length < 443 ||
        Buffer.from(account.data.subarray(0, 8)).toString('hex') !== 'dbbed53700e3c69a') { result[address] = null; continue; }
      const market = reader.program.coder.accounts.decode('market', account.data);
      result[address] = market.collateralMint.equals(MINT) ? market : null;
    }
  }
  return result;
}

export async function createdMarkets(address) {
  const rows = await connection.getProgramAccounts(PROGRAM, {
    filters: [{ memcmp: { offset: 0, bytes: 'dkokXHR3DTw' } }, { memcmp: { offset: 8, bytes: address } },
      { memcmp: { offset: 48, bytes: MINT.toBase58() } }],
    dataSlice: { offset: 0, length: 0 },
  });
  return rows.map(({ pubkey }) => ({ address: pubkey.toBase58() }));
}

// The public devnet node can reject batched getTransaction calls. Read confirmed
// receipts individually and reuse them when the market, proof and directory overlap.
const confirmedRecords = new Map();
async function transactionRecord(signature) {
  if (confirmedRecords.has(signature)) return confirmedRecords.get(signature);
  for (let attempt = 0; ; attempt++) {
    try {
      const record = await connection.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
      if (record) {
        if (confirmedRecords.size >= 128) confirmedRecords.delete(confirmedRecords.keys().next().value);
        confirmedRecords.set(signature, record);
      }
      return record;
    } catch (error) {
      if (attempt >= 3 || !/rate limit|too many requests|429/i.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function transactionRecords(signatures) {
  const result = [];
  for (const signature of signatures) result.push(await transactionRecord(signature));
  return result;
}

export async function directoryPage(before) {
  const history = await connection.getSignaturesForAddress(DIRECTORY, { before, limit: 16 }, 'confirmed');
  const signatures = history.filter((entry) => !entry.err && entry.memo?.includes(PREFIX)).map((entry) => entry.signature);
  const refs = [];
  for (let i = 0; i < signatures.length; i += 8) {
    const records = await transactionRecords(signatures.slice(i, i + 8));
    records.forEach((record, index) => {
      if (!record || record.meta?.err) return;
      const init = record.transaction.message.instructions.find((ix) => ix.programId.equals(PROGRAM)
        && ix.accounts?.[2]?.equals(MINT) && reader.program.coder.instruction.decode(ix.data, 'base58')?.name === 'initializeMarket');
      if (init) refs.push({ address: init.accounts[1].toBase58(), signature: signatures[i + index] });
    });
  }
  return { items: refs, before: history.length === 16 ? history.at(-1).signature : null };
}

export async function walletActivity(address, before) {
  const history = await connection.getSignaturesForAddress(new PublicKey(address), { before, limit: 20 }, 'confirmed');
  const saved = new Map(receipts().map((entry) => [entry.signature, entry.label]));
  return { items: history.map((entry) => ({
    signature: entry.signature, time: entry.blockTime && entry.blockTime * 1000,
    label: entry.err ? 'Failed transaction' : saved.get(entry.signature) || (entry.memo?.includes(PREFIX) ? 'Market creation' : 'Confirmed wallet transaction'),
  })), before: history.length === 20 ? history.at(-1).signature : null };
}

async function* creationCandidates(address, hint) {
  if (hint && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(hint) && utils.bytes.bs58.decode(hint).length === 64) yield hint;
  let before;
  do {
    const page = await connection.getSignaturesForAddress(new PublicKey(address), { before, limit: 100 }, 'confirmed');
    const matches = page.filter((entry) => !entry.err && entry.memo?.includes(PREFIX));
    for (const entry of matches) if (entry.signature !== hint) yield entry.signature;
    if (page.length < 100) return;
    before = page.at(-1).signature;
  } while (before);
}

export async function getRules(ref, market) {
  const candidates = creationCandidates(ref.address, ref.signature);
  const expected = new PublicKey(ref.address);
  for await (const signature of candidates) {
    const transaction = await transactionRecord(signature);
    if (!transaction || transaction.meta?.err) continue;
    const message = transaction.transaction.message;
    if (!message.accountKeys.some((item) => item.signer && item.pubkey.equals(market.authority))) continue;
    const creation = message.instructions.find((item) => item.programId.equals(PROGRAM)
      && item.accounts?.[0]?.equals(market.authority) && item.accounts[1]?.equals(expected)
      && item.accounts[2]?.equals(MINT) && reader.program.coder.instruction.decode(item.data, 'base58')?.name === 'initializeMarket');
    if (!creation) continue;
    const record = message.instructions.find((item) => item.programId.equals(MEMO) && typeof item.parsed === 'string' && item.parsed.startsWith(PREFIX));
    if (!record) continue;
    try {
      const info = JSON.parse(record.parsed.slice(PREFIX.length));
      if (typeof info.rules === 'string' && CATEGORIES.includes(info.category)) return { ...info, signature };
    } catch { /* Keep looking for the creation memo. */ }
  }
  return null;
}

export async function recentTrades(address) {
  const market = new PublicKey(address);
  const history = await connection.getSignaturesForAddress(market, { limit: 12 }, 'confirmed');
  const signatures = history.filter((entry) => !entry.err).map((entry) => entry.signature);
  if (!signatures.length) return [];
  const transactions = await transactionRecords(signatures);
  return transactions.flatMap((transaction, index) => readMarketSwaps(transaction, signatures[index], market));
}

function settlement(direction, instruction, entries, amount) {
  if (direction === 'yesToNo' || direction === 'noToYes') return { volume: 0, fee: 0 };
  const [vault, wallet, daoFee, creatorFee] = [5, 6, 9, 10].map((index) => instruction.accounts[index]?.toBase58());
  if (!vault || !wallet || !creatorFee || !daoFee || !entries?.length) return null;
  const isBuy = direction === 'usdcToYes' || direction === 'usdcToNo';
  const source = isBuy ? wallet : vault;
  const target = isBuy ? vault : wallet;
  let net = 0;
  let fee = 0;
  const stack = instruction.stackHeight ?? 1;
  for (const item of entries) {
    if (item.stackHeight != null && item.stackHeight !== stack + 1) continue;
    if (item.program !== 'spl-token' || !['transfer', 'transferChecked'].includes(item.parsed?.type)) continue;
    const data = item.parsed.info;
    const value = Number(data.amount ?? data.tokenAmount?.amount);
    if (data.source !== source || !Number.isSafeInteger(value) || value < 0) continue;
    if (data.destination === target) net += value;
    else if (data.destination === creatorFee || data.destination === daoFee) fee += value;
  }
  if (isBuy) {
    const fullFee = feeOf(amount);
    const expected = creatorFee === PROGRAM.toBase58() ? daoCut(fullFee) : fullFee;
    if (net !== amount - fullFee || fee !== expected) return null;
    return { volume: amount, fee };
  }
  const volume = net + fee;
  if (!Number.isSafeInteger(volume)) return null;
  const fullFee = feeOf(volume);
  const expected = creatorFee === PROGRAM.toBase58() ? daoCut(fullFee) : fullFee;
  if (!volume || fee !== expected) return null;
  return { volume, fee };
}

export function readMarketSwaps(transaction, signature, market) {
  if (!transaction || transaction.meta?.err) return [];
  const top = transaction.transaction.message.instructions;
  const inner = new Map((transaction.meta?.innerInstructions || []).map((group) => [group.index, group.instructions]));
  function collect(instruction, entries) {
    if (!instruction.programId.equals(PROGRAM) || !instruction.accounts?.[1]?.equals(market)) return [];
    const decoded = reader.program.coder.instruction.decode(instruction.data, 'base58');
    if (decoded?.name !== 'swap') return [];
    const direction = Object.keys(decoded.data.direction)[0];
    const input = decoded.data.amountIn.toNumber();
    return [{ signature, direction, input, wallet: instruction.accounts[0].toBase58(), timestamp: transaction.blockTime, settlement: settlement(direction, instruction, entries, input) }];
  }
  return top.flatMap((instruction, index) => {
    const descendants = inner.get(index) || [];
    return [...collect(instruction, descendants), ...descendants.flatMap((item, i) => {
      if (!item.stackHeight || !item.programId.equals(PROGRAM)) return [];
      const children = [];
      for (let j = i + 1; j < descendants.length && descendants[j].stackHeight > item.stackHeight; j++) children.push(descendants[j]);
      return collect(item, children);
    })];
  });
}

export function settlementMemo(url, explanation) {
  let source;
  try { source = new URL(url.trim()); } catch { throw new Error('Enter the full URL of the settlement source.'); }
  if (source.protocol !== 'https:' || source.username || source.password) throw new Error('Use an HTTPS evidence link without credentials.');
  const note = explanation.trim();
  if (!note) throw new Error('Explain how the source supports the outcome.');
  const payload = `${EVIDENCE_PREFIX}${JSON.stringify({ url: source.href, explanation: note })}`;
  if (new TextEncoder().encode(payload).length > EVIDENCE_LIMIT) throw new Error('Shorten the evidence link or explanation.');
  return payload;
}

function readEvidence(instructions) {
  for (const instruction of instructions) {
    const memo = instruction.parsed;
    if (!instruction.programId.equals(MEMO) || typeof memo !== 'string' || !memo.startsWith(EVIDENCE_PREFIX)) continue;
    try {
      const { url, explanation } = JSON.parse(memo.slice(EVIDENCE_PREFIX.length));
      const canonical = settlementMemo(url, explanation);
      return JSON.parse(canonical.slice(EVIDENCE_PREFIX.length));
    } catch { /* Ignore unsupported evidence memos. */ }
  }
  return null;
}

export async function marketProofPage(ref, creationSignature, before) {
  const market = new PublicKey(ref.address);
  const limit = 12;
  const history = await connection.getSignaturesForAddress(market, { limit, before }, 'confirmed');
  const creationIndex = history.findIndex(({ signature }) => signature === creationSignature);
  const confirmed = (creationIndex >= 0 ? history.slice(0, creationIndex) : history).filter(({ err }) => !err);
  const trades = [];
  const lifecycle = [];
  let unavailable = 0;
  for (let i = 0; i < confirmed.length; i += 8) {
    const signatures = confirmed.slice(i, i + 8).map(({ signature }) => signature);
    const records = await transactionRecords(signatures);
    records.forEach((record, index) => {
      if (!record) unavailable++;
      else {
        const signature = signatures[index];
        trades.push(...readMarketSwaps(record, signature, market));
        const instructions = [...record.transaction.message.instructions, ...(record.meta?.innerInstructions || []).flatMap((group) => group.instructions)];
        const names = new Set(instructions.flatMap((instruction) => {
          if (!instruction.programId.equals(PROGRAM) || !instruction.accounts?.[1]?.equals(market)) return [];
          return [reader.program.coder.instruction.decode(instruction.data, 'base58')?.name];
        }));
        if (names.has('resolveMarket')) lifecycle.push({ signature, label: 'Market resolution', evidence: readEvidence(instructions) });
        if (names.has('claimLpResiduals')) lifecycle.push({ signature, label: 'Liquidity provider residuals' });
        if (names.has('claimWinnings')) lifecycle.push({ signature, label: 'Winning share redemption' });
      }
    });
  }
  return {
    trades, lifecycle, unavailable, historyComplete: creationIndex >= 0,
    before: creationIndex < 0 && history.length === limit ? history.at(-1).signature : null,
  };
}

export function combineProof(previous, page) {
  const trades = [...(previous?.trades || []), ...page.trades];
  const appearances = new Map();
  for (const trade of trades) {
    if (!appearances.has(trade.wallet)) appearances.set(trade.wallet, new Set());
    appearances.get(trade.wallet).add(trade.signature);
  }
  const returningWallets = [...appearances.values()].filter((transactions) => transactions.size > 1).length;
  return {
    ...page, trades, lifecycle: [...(previous?.lifecycle || []), ...page.lifecycle],
    unavailable: (previous?.unavailable || 0) + page.unavailable,
    wallets: appearances.size, returningWallets, singleTradeWallets: appearances.size - returningWallets,
    volume: trades.reduce((total, entry) => total + (entry.settlement?.volume || 0), 0),
    fees: trades.reduce((total, entry) => total + (entry.settlement?.fee || 0), 0),
    partialTrades: trades.filter((entry) => !entry.settlement).length,
  };
}

export async function resolutionEvidence(address) {
  let before;
  do {
    const page = await marketProofPage({ address }, null, before);
    const resolution = page.lifecycle.find((entry) => entry.label === 'Market resolution');
    if (resolution) return resolution;
    before = page.before;
  } while (before);
  return null;
}

export async function swap(wallet, address, side, mode, input, minimumOutput, source, progress) {
  const memo = /^[0-9a-f]{24}$/.test(source || '') ? `OddsTile/Source/1:${source}` : undefined;
  const client = await signingClient(wallet, memo, progress);
  const current = await getMarket(address);
  const estimate = quote(current, side, mode, input, current.authority?.equals(wallet.publicKey));
  if (!estimate) throw new Error('A quote is unavailable. Check the amount and refresh the market.');
  if (!Number.isSafeInteger(minimumOutput) || minimumOutput < 1 || estimate.protocolOut < minimumOutput) {
    throw new Error('The price moved below your minimum. Review the updated quote and submit again.');
  }
  const direction = directions[mode][side];
  return client.send.swap(new PublicKey(address), direction, input, minimumOutput);
}

export async function marketAction(wallet, address, action, side, evidence, progress) {
  const client = await signingClient(wallet, undefined, progress);
  const key = new PublicKey(address);
  if (action === 'resolve') {
    const data = Buffer.from(settlementMemo(evidence?.url || '', evidence?.explanation || ''));
    return client.sendIxs([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      await client.ix.resolveMarket({ signer: wallet.publicKey, market: key, side }),
      new TransactionInstruction({ programId: MEMO, keys: [], data }),
    ]);
  }
  if (action === 'residuals') return client.send.claimLpResiduals(key);
  if (action === 'claim') return client.send.claimWinnings(key);
  throw new Error('Unknown market action.');
}

export function describeError(error) {
  const message = error?.message || String(error);
  if (/4001|user rejected|user denied|request rejected|declined/i.test(message) || error?.code === 4001) return 'Wallet approval was declined.';
  if (/SlippageExceeded|6007/.test(message)) return 'The price moved before the trade confirmed. Refresh the quote and try again.';
  if (/insufficient (funds|lamports)|Attempt to debit/i.test(message)) return 'Your test wallet needs more funds. Use the faucet and try again.';
  if (/429|Too Many Requests/.test(message)) return 'Devnet is rate limiting requests. Wait a moment and retry.';
  if (/block height exceeded|was not confirmed|timeout/i.test(message)) {
    const signature = message.match(/Receipt ([a-zA-Z0-9]+)/)?.[1];
    return `Confirmation took too long. Check your wallet and market state before retrying.${signature ? ` Receipt ${signature}` : ''}`;
  }
  return message.split('\n')[0];
}
