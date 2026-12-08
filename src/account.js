import { PublicKey } from '@solana/web3.js';

const preference = 'oddstile.wallet.provider';
const providers = {
  Phantom: () => window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null),
  Solflare: () => window.solflare,
};
export const availableWallets = () => Object.keys(providers).filter((name) => providers[name]()?.signMessage && providers[name]()?.signTransaction);

let selected;
function chosenProvider() {
  let name = selected;
  try { name = localStorage.getItem(preference) || selected; } catch { /* An embedded page may lack storage access. */ }
  return providers[name]?.();
}

export function canSignWithSession(address) {
  const provider = chosenProvider();
  return Boolean(provider?.signTransaction && (!provider.publicKey || provider.publicKey.toString() === address));
}

async function request(action, details) {
  const response = await fetch(`/api/auth/${action}`, {
    credentials: 'same-origin', cache: 'no-store',
    ...(details === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details),
    }),
  });
  if (action === 'session' && response.status === 401) return { account: null };
  let result;
  try { result = await response.json(); }
  catch { throw new Error('Wallet sign-in is unavailable. Try again shortly.'); }
  if (!response.ok) throw new Error(result.error || 'The wallet request did not complete.');
  return result;
}

export const readSession = async () => (await request('session')).account;
export const endSession = () => request('logout', {});

export async function signIn(name) {
  const provider = providers[name]?.();
  if (!provider) throw new Error(`Open OddsTile in ${name} or enable its browser extension.`);
  const connected = await provider.connect();
  const address = (provider.publicKey || connected?.publicKey)?.toString();
  const { message } = await request('nonce', { address });
  const signed = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
  if (provider.publicKey?.toString() !== address) throw new Error('Wallet changed. Choose your wallet again.');
  const signature = Buffer.from(signed.signature || signed).toString('base64');
  const { account } = await request('verify', { address, signature });
  selected = name;
  try { localStorage.setItem(preference, name); } catch { /* The current page keeps the provider in memory. */ }
  return account;
}

export async function signSessionMessage(address, message) {
  const provider = chosenProvider();
  if (!provider?.signMessage) throw new Error('Open OddsTile in the wallet you used to sign in.');
  if (!provider.publicKey) await provider.connect();
  if (provider.publicKey?.toString() !== address) throw new Error('Select the wallet you signed in with.');
  const signed = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
  if (provider.publicKey?.toString() !== address) throw new Error('The signing wallet changed. Try again.');
  return Buffer.from(signed.signature || signed).toString('base64');
}

export function sessionWallet(account) {
  const publicKey = new PublicKey(account.id);
  async function signTransaction(transaction) {
    const provider = chosenProvider();
    if (!provider) throw new Error('Open this market in your wallet browser or enable the wallet extension you signed in with.');
    if (!provider.publicKey) await provider.connect();
    if (provider.publicKey?.toString() !== account.id) throw new Error('Select the wallet you signed in with.');
    return provider.signTransaction(transaction);
  }
  return { publicKey, signTransaction, async signAllTransactions(transactions) {
    const signed = [];
    for (const transaction of transactions) signed.push(await signTransaction(transaction));
    return signed;
  } };
}

export function observeWallet(address, onDisconnect) {
  const provider = chosenProvider();
  if (!provider?.on) return () => {};
  const change = (key) => { if (key?.toString() !== address) onDisconnect(); };
  provider.on('accountChanged', change);
  provider.on('disconnect', onDisconnect);
  return () => {
    provider.removeListener?.('accountChanged', change);
    provider.removeListener?.('disconnect', onDisconnect);
  };
}

export async function requireAccount(id) {
  if (!id || (await readSession())?.id !== id) {
    window.dispatchEvent(new Event('oddstile-session-ended'));
    throw new Error('Your session ended. Sign in again to continue.');
  }
}
