import { marketState, readName } from './chain.js';

export async function feature(route, body) {
  const response = await fetch(`/api/features/${route}`, body === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Request unavailable.'), { status: response.status });
  return result;
}

const urlSource = new URLSearchParams(location.search).get('source');
export const publisherSource = /^[0-9a-f]{24}$/.test(urlSource || '') ? urlSource : null;

const incomingVisit = new URLSearchParams(location.search).get('visit');
let visitId = /^[0-9a-f-]{36}$/.test(incomingVisit || '') ? incomingVisit : null;

export function publisherVisit() {
  if (!publisherSource) return null;
  const key = 'oddstile.visit.' + publisherSource;
  try {
    visitId ||= sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, visitId);
  } catch { visitId ||= crypto.randomUUID(); }
  return visitId;
}

export function recordVisit(market, event) {
  const visit = publisherVisit();
  if (visit) void feature('visit', { id: publisherSource, market, visit, event }).catch(() => {});
}

function readAttributions(wallet) {
  try {
    const records = JSON.parse(localStorage.getItem(`oddstile.attribution.${wallet}`) || '[]');
    return Array.isArray(records) ? records.filter((record) => record && typeof record.signature === 'string') : [];
  }
  catch { return []; }
}

function writeAttributions(wallet, records) {
  try { localStorage.setItem(`oddstile.attribution.${wallet}`, JSON.stringify(records)); }
  catch { /* The current browser can still try to submit. */ }
}

async function sendAttribution(wallet, record) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await feature('attribute', record);
      writeAttributions(wallet, readAttributions(wallet).filter((item) => item.signature !== record.signature));
      return;
    } catch (error) {
      if (![409, 429, 502].includes(error.status)) {
        if ([400, 404].includes(error.status)) writeAttributions(wallet, readAttributions(wallet).filter((item) => item.signature !== record.signature));
        throw error;
      }
      if (attempt === 3) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1500));
  }
}

export async function attributeSwap(wallet, market, signature) {
  if (!publisherSource) return;
  const record = { id: publisherSource, market, signature };
  writeAttributions(wallet, [record, ...readAttributions(wallet).filter((item) => item.signature !== signature)].slice(0, 25));
  return sendAttribution(wallet, record);
}

export async function flushAttributions(wallet) {
  for (const record of readAttributions(wallet)) {
    try { await sendAttribution(wallet, record); }
    catch (error) { if (![400, 404].includes(error.status)) break; }
  }
}

export const templates = [
  { name: 'Community milestone', category: 'Community', question: 'Will we reach [target] by the deadline?', rules: 'YES if [public dashboard] records at least [target] by close. Otherwise NO.' },
  { name: 'Market price', category: 'Crypto', question: 'Will [asset] reach [price] before close?', rules: 'YES if [price feed and currency] records [price] or higher in [measurement window]. Otherwise NO.' },
  { name: 'Match outcome', category: 'Sports', question: 'Will [team] win against [opponent]?', rules: 'YES if [official match report] lists [team] as winner, including overtime. Otherwise NO.' },
];

export function templateChecks(question, rules) {
  return {
    ready: Boolean(question.trim() && rules.trim() && !/\[[^\]]*\]/.test(question + rules)),
    hasOutcome: /\b(yes|no)\b/i.test(rules),
    hasSource: /https?:|\b(source|official|report|dashboard|feed|explorer|confirm|receipt)\b/i.test(rules),
  };
}

export function alertStage(market, holding) {
  if (holding?.claimable) return 3;
  const state = marketState(market);
  return state.winner ? 2 : state.expired ? 1 : 0;
}

export async function newsletterCard(market) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  await Promise.all([document.fonts.load('500 24px "Instrument Sans"'), document.fonts.load('700 63px "Instrument Sans"', readName(market))]);
  ctx.fillStyle = '#182b21'; ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = '#d9ef9b'; ctx.font = '700 29px "Instrument Sans",sans-serif';
  ctx.fillText('ODDSTILE   /   SOLANA DEVNET', 64, 88);
  ctx.fillStyle = '#fefdf6'; ctx.font = '670 63px "Instrument Sans",sans-serif';
  let line = ''; let y = 192;
  for (const word of readName(market).split(/\s+/)) {
    const test = line ? line + ' ' + word : word;
    if (line && ctx.measureText(test).width > 1065) { ctx.fillText(line, 64, y, 1065); line = word; y += 78; }
    else line = test;
  }
  ctx.fillText(line, 64, y, 1065);
  const state = marketState(market);
  const status = state.winner ? `${state.winner.toUpperCase()} won` :
    state.expired ? 'Trading closed' : `YES ${Math.round(state.price * 100)}¢     /     NO ${100 - Math.round(state.price * 100)}¢`;
  ctx.font = '700 49px "Instrument Sans",sans-serif'; ctx.fillStyle = '#d9ef9b'; ctx.fillText(status, 64, 492);
  ctx.font = '500 24px "Instrument Sans",sans-serif'; ctx.fillStyle = '#e2e8d5';
  ctx.fillText('Market snapshot  ·  ' + new Date().toISOString().slice(0, 16).replace('T',' ') + ' UTC  ·  Open the market for live odds', 64, 555, 1070);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not export the market card.');
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href; link.download = 'oddstile-newsletter.png'; link.click();
  setTimeout(() => URL.revokeObjectURL(href), 15_000);
}
