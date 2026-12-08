import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineProof, settlementMemo } from '../src/chain.js';

test('settlement evidence requires a bounded HTTPS source and explanation', () => {
  const prefix = 'OddsTile/Settlement/1:';
  assert.equal(settlementMemo('https://example.org/result', ' The reference shows YES. '), prefix + JSON.stringify({
    url: 'https://example.org/result', explanation: 'The reference shows YES.',
  }));
  assert.throws(() => settlementMemo('javascript:alert(1)', 'YES'), /HTTPS/);
  assert.throws(() => settlementMemo('https://user:pass@example.org/', 'YES'), /credentials/);
  assert.throws(() => settlementMemo('https://example.org/', '日'.repeat(240)), /shorten/i);
});

test('proof pagination accumulates totals and counts returning wallets by distinct receipts', () => {
  const trade = (wallet, signature, volume, fee) => ({ wallet, signature, settlement: { volume, fee } });
  const newest = combineProof(null, {
    trades: [trade('a', 'receipt-3', 12, 1), trade('a', 'receipt-3', 8, 1), trade('b', 'receipt-2', 10, 1)],
    lifecycle: [], unavailable: 0, historyComplete: false, before: 'receipt-2',
  });
  assert.deepEqual([newest.wallets, newest.returningWallets, newest.singleTradeWallets], [2, 0, 2]);
  const full = combineProof(newest, {
    trades: [trade('a', 'receipt-1', 15, 2)], lifecycle: [], unavailable: 0, historyComplete: true, before: null,
  });
  assert.equal(full.historyComplete, true);
  assert.deepEqual([full.wallets, full.returningWallets, full.singleTradeWallets, full.volume, full.fees], [2, 1, 1, 45, 5]);
});
