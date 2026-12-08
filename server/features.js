import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { utils } from '@anchor-lang/core';
import { Connection, PublicKey } from '@solana/web3.js';
import { clientAddress, httpError, readBody, reply, requestOrigin, verifyWalletSignature } from './auth.js';
import { prepareDatabase } from './database.js';

const program = 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y';
const mint = '3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ';
const devnet = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const memoProgram = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const swapDiscriminator = 'f8c69e91e17587c8';

function address(value) {
  try { if (typeof value === 'string' && new PublicKey(value).toBase58() === value) return value; }
  catch { /* Report invalid addresses consistently. */ }
  throw httpError(400, 'Enter a valid Solana address.');
}

function sourceText(value) {
  const label = typeof value === 'string' && value.trim();
  if (!label || label.length > 100) throw httpError(400, 'Enter an article label up to 100 characters.');
  return label;
}

function reviewContents(details) {
  let url;
  try { url = new URL(details.url); } catch { throw httpError(400, 'Enter a valid evidence URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw httpError(400, 'An HTTPS evidence URL is required.');
  const explanation = typeof details.explanation === 'string' && details.explanation.trim();
  if (!['yes', 'no'].includes(details.side) || !explanation || Buffer.byteLength(JSON.stringify({url:url.href, explanation})) > 600)
    throw httpError(400, 'Select an outcome and enter a concise explanation.');
  return { url: url.href, explanation };
}

function approvalMessage(origin, row) {
  return [
    'OddsTile settlement review', origin, `Market: ${row.market}`, `Editor: ${row.editor}`,
    `Proposal: ${row.id}`, `Decision: ${row.side.toUpperCase()}`, `Evidence: ${row.url}`, row.explanation,
  ].join('\n');
}

export function featuresMiddleware({
  identity, database = process.env.ODDSTILE_AUTH_DB || resolve('.data', 'accounts.sqlite'), connect,
  origin = process.env.ODDSTILE_ORIGIN, endpoint = process.env.ODDSTILE_DEVNET_RPC,
  connection = new Connection(endpoint || 'https://api.devnet.solana.com', 'confirmed'),
}) {
  const query = prepareDatabase(database, connect, `
    CREATE TABLE IF NOT EXISTS publisher_sources (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, market TEXT NOT NULL, label TEXT NOT NULL, signature TEXT, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS publisher_sources_owner ON publisher_sources(owner, created);
    CREATE TABLE IF NOT EXISTS publisher_counts (
      source TEXT NOT NULL, visit TEXT NOT NULL, event TEXT NOT NULL, PRIMARY KEY(source, visit, event)
    );
    CREATE TABLE IF NOT EXISTS attributed_swaps (
      signature TEXT PRIMARY KEY, source TEXT NOT NULL, wallet TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS follows (
      wallet TEXT NOT NULL, market TEXT NOT NULL, created INTEGER NOT NULL, read_stage INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(wallet, market)
    );
    CREATE TABLE IF NOT EXISTS editor_reviews (
      market TEXT PRIMARY KEY, id TEXT NOT NULL, owner TEXT NOT NULL, editor TEXT NOT NULL,
      side TEXT NOT NULL, url TEXT NOT NULL, explanation TEXT NOT NULL, approval TEXT
    );
  `);
  const source = query('SELECT * FROM publisher_sources WHERE id=?');
  const review = query('SELECT * FROM editor_reviews WHERE market=?');
  let checkedCluster;
  const quotas = new Map();

  async function verifyCluster() {
    checkedCluster ??= connection.getGenesisHash().then((hash) => {
      if (hash !== devnet) throw new Error('Unexpected devnet cluster');
    }).catch((error) => { checkedCluster = null; throw error; });
    await checkedCluster;
  }

  async function marketAccount(market) {
    await verifyCluster();
    const account = await connection.getAccountInfo(new PublicKey(market));
    if (!account || account.data.length < 443 || account.owner.toBase58() !== program ||
      account.data.subarray(0, 8).toString('hex') !== 'dbbed53700e3c69a' ||
      new PublicKey(account.data.subarray(48, 80)).toBase58() !== mint)
      throw httpError(404, 'Devnet market unavailable.');
    return account.data;
  }

  async function assertOwner(market, wallet) {
    const data = await marketAccount(market);
    if (new PublicKey(data.subarray(8, 40)).toBase58() !== wallet)
      throw httpError(403, 'Only the market authority can do this.');
    return data;
  }

  async function handle(req, res, route, url) {
    const caller = (await identity?.(req))?.id;
    const expected = requestOrigin(req, origin);
    const isPost = req.method === 'POST';
    if (isPost && req.headers.origin !== expected) throw httpError(403, 'Open OddsTile in its own tab and try again.');
    if (isPost) {
      const now = Date.now();
      for (const [key, item] of quotas) if (item.until < now) quotas.delete(key);
      const key = caller || clientAddress(req);
      const item = quotas.get(key) || { until: now + 60_000, count: 0 };
      if (++item.count > 120 || (!quotas.has(key) && quotas.size >= 2048)) throw httpError(429, 'Too many requests. Try again in a moment.');
      quotas.set(key, item);
    }
    if (!caller && route !== 'visit') throw httpError(401, 'Sign in with a Solana wallet.');
    const input = isPost ? await readBody(req) : null;

    if (route === 'sources' && req.method === 'GET') return reply(res, 200, { sources: await query(`
      SELECT s.*, (SELECT COUNT(*) FROM publisher_counts c WHERE c.source=s.id AND event='view') AS views,
        (SELECT COUNT(*) FROM publisher_counts c WHERE c.source=s.id AND event='click') AS clicks,
        (SELECT COUNT(*) FROM attributed_swaps a WHERE a.source=s.id) AS swaps,
        (SELECT COUNT(DISTINCT wallet) FROM attributed_swaps a WHERE a.source=s.id) AS wallets
      FROM publisher_sources s WHERE owner=? ORDER BY created DESC`).all(caller) });

    if (route === 'sources' && isPost) {
      const market = address(input?.market);
      await assertOwner(market, caller);
      const label = sourceText(input?.label);
      const id = randomBytes(12).toString('hex');
      const signature = typeof input.signature === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(input.signature) ? input.signature : null;
      await query('INSERT INTO publisher_sources VALUES (?, ?, ?, ?, ?, ?)').run(id, caller, market, label, signature, Date.now());
      return reply(res, 201, { id, market, label, signature });
    }

    if (route === 'visit' && isPost) {
      const record = typeof input?.id === 'string' && await source.get(input.id);
      if (!record || record.market !== input.market) throw httpError(404, 'Publisher link unavailable.');
      if (!['view','click'].includes(input.event) || typeof input.visit !== 'string' || !/^[0-9a-f-]{36}$/.test(input.visit))
        throw httpError(400, 'Invalid publisher visit.');
      await query('INSERT OR IGNORE INTO publisher_counts VALUES (?, ?, ?)').run(record.id, input.visit, input.event);
      return reply(res, 200, {});
    }

    if (route === 'attribute' && isPost) {
      const record = typeof input?.id === 'string' && await source.get(input.id);
      if (!record || record.market !== input.market) throw httpError(404, 'Publisher link unavailable.');
      if (typeof input.signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(input.signature)) throw httpError(400, 'Invalid swap receipt.');
      const findSwap = query('SELECT source, wallet FROM attributed_swaps WHERE signature=?');
      const existing = await findSwap.get(input.signature);
      if (existing) {
        if (existing.source === record.id && existing.wallet === caller) return reply(res, 200, {});
        throw httpError(400, 'This swap is already attributed to another link.');
      }
      await verifyCluster();
      const tx = await connection.getParsedTransaction(input.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      if (!tx) throw httpError(409, 'The attributed swap has not reached this RPC yet.');
      const { instructions, accountKeys } = tx.transaction.message;
      const signed = accountKeys.some(({pubkey, signer}) => signer && pubkey.toBase58() === caller);
      const swap = instructions.some((ix) => ix.programId.toBase58() === program &&
        ix.accounts?.[0]?.toBase58() === caller && ix.accounts?.[1]?.toBase58() === record.market &&
        typeof ix.data === 'string' && Buffer.from(utils.bytes.bs58.decode(ix.data)).subarray(0, 8).toString('hex') === swapDiscriminator);
      const tagged = instructions.some((ix) => ix.programId.toBase58() === memoProgram && ix.parsed === `OddsTile/Source/1:${record.id}`);
      if (tx.meta?.err || !signed || !swap || !tagged) throw httpError(400, 'The receipt does not contain your confirmed market swap.');
      const inserted = await query('INSERT OR IGNORE INTO attributed_swaps VALUES (?, ?, ?) RETURNING signature').get(input.signature, record.id, caller);
      if (!inserted) {
        const winner = await findSwap.get(input.signature);
        if (winner?.source !== record.id || winner.wallet !== caller) throw httpError(400, 'This swap is already attributed to another link.');
      }
      return reply(res, 200, {});
    }

    if (route === 'follows' && req.method === 'GET')
      return reply(res, 200, { follows: await query('SELECT market, read_stage FROM follows WHERE wallet=? ORDER BY created DESC').all(caller) });

    if (route === 'follows' && isPost) {
      const market = address(input?.market);
      if (input.action === 'follow') {
        await marketAccount(market);
        const follow = await query(`INSERT OR IGNORE INTO follows (wallet, market, created)
          SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM follows WHERE wallet=?) < 50 RETURNING market`)
          .get(caller, market, Date.now(), caller);
        if (!follow && !await query('SELECT market FROM follows WHERE wallet=? AND market=?').get(caller, market))
          throw httpError(400, 'You can follow up to 50 markets.');
      } else if (input.action === 'unfollow') await query('DELETE FROM follows WHERE wallet=? AND market=?').run(caller, market);
      else if (input.action === 'read' && [1, 2, 3].includes(input.stage)) await query('UPDATE follows SET read_stage=MAX(read_stage,?) WHERE wallet=? AND market=?').run(input.stage, caller, market);
      else throw httpError(400, 'Unknown alert action.');
      return reply(res, 200, {});
    }

    if (route === 'reviews' && req.method === 'GET') {
      const market = url.searchParams.get('market');
      const rows = market ? [await review.get(address(market))].filter(Boolean) :
        await query('SELECT * FROM editor_reviews WHERE owner=? OR editor=?').all(caller, caller);
      return reply(res, 200, { reviews: rows.filter((r) => r.owner === caller || r.editor === caller).map((r) => ({ ...r, message: approvalMessage(expected, r) })) });
    }

    if (route === 'reviews' && isPost) {
      const market = address(input?.market);
      if (input.action === 'propose') {
        const data = await assertOwner(market, caller);
        if (data.readBigInt64LE(184) > BigInt(Math.floor(Date.now() / 1000))) throw httpError(409, 'Wait until the market closes to propose the outcome.');
        const editor = address(input.editor);
        if (editor === caller || !PublicKey.isOnCurve(new PublicKey(editor).toBytes())) throw httpError(400, 'Choose a different editor wallet.');
        const { url: evidenceURL, explanation } = reviewContents(input);
        await query(`INSERT INTO editor_reviews VALUES (?,?,?,?,?,?,?,NULL) ON CONFLICT(market) DO UPDATE SET
          id=excluded.id, editor=excluded.editor, side=excluded.side, url=excluded.url, explanation=excluded.explanation, approval=NULL`)
          .run(market, randomBytes(16).toString('hex'), caller, editor, input.side, evidenceURL, explanation);
      } else if (input.action === 'approve') {
        const proposal = await review.get(market);
        if (!proposal || proposal.editor !== caller || proposal.id !== input.id) throw httpError(409, 'This proposal has changed or needs the assigned editor.');
        if (!verifyWalletSignature(caller, approvalMessage(expected, proposal), input.signature)) throw httpError(401, 'The editor signature could not be verified.');
        const approved = await query('UPDATE editor_reviews SET approval=? WHERE market=? AND id=? RETURNING id').get(input.signature, market, input.id);
        if (!approved) throw httpError(409, 'This proposal has changed or needs the assigned editor.');
      } else throw httpError(400, 'Unknown editor action.');
      return reply(res, 200, {});
    }

    throw httpError(405, 'Unsupported publisher request.');
  }

  return (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    const match = /^\/api\/features\/(sources|visit|attribute|follows|reviews)$/.exec(url.pathname);
    if (!match) return next();
    return handle(req, res, match[1], url).catch((error) => {
      if (!error.status) console.error('OddsTile feature request failed:', error.code || error.name);
      if (!res.headersSent) reply(res, error.status || 502, { error: error.status ? error.message : 'Could not check Solana or load this record. Try again.' });
    });
  };
}
