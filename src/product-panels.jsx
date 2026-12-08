import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import * as chain from './chain.js';
import { signSessionMessage } from './account.js';
import { alertStage, feature, newsletterCard } from './features.js';

export function useFeatureRead(route) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setError(''); setBusy(true);
    try { setData(await feature(route)); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }, [route]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, busy, load };
}

function Message({ error, status }) {
  return error ? <p className="notice error" role="alert">{error}</p> : status ? <p className="field-help" role="status">{status}</p> : null;
}

export function PublisherAnalytics({ market, refData, urlFor, embedFor, copyText }) {
  const { data, error, busy, load } = useFeatureRead('sources');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({});

  async function add(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await feature('sources', { market: refData.address, signature: refData.signature, label });
      setLabel(''); setMessage({ status: 'Article link created.' });
      await load();
    } catch (err) { setMessage({ error: err.message }); }
    finally { setSaving(false); }
  }

  async function copy(value) {
    try { await copyText(value); setMessage({ status: 'Copied to clipboard.' }); }
    catch (err) { setMessage({ error: err.message }); }
  }

  const sources = data?.sources.filter((item) => !refData || item.market === refData.address);
  return <article className="surface market-info product-panel">
    <h2>Article analytics</h2>
    <p>Create a separate link or embed for each article. A swap counts after its source ID is confirmed on Solana.</p>
    {refData && <form className="feature-inline" onSubmit={add}>
      <label htmlFor="article-label">Article label</label>
      <div><input id="article-label" value={label} maxLength={100} placeholder="e.g. Friday newsletter" required onChange={(e) => setLabel(e.target.value)}/>
      <button className="button primary" disabled={saving}>{saving ? 'Creating…' : 'Create article link'}</button></div>
    </form>}
    <button type="button" className="button secondary" disabled={busy} onClick={load}>{busy ? 'Reading analytics…' : 'Refresh analytics'}</button>
    <Message error={error} {...message}/>
    {!busy && sources?.length === 0 && <p className="field-help">Open one of your markets to create an article link.</p>}
    {sources?.map((item) => {
      const ref = { address: item.market, signature: item.signature };
      return <section className="feature-row" key={item.id}>
        <h3>{item.label}</h3>
        <dl className="feature-stats">
          <div><dt>Visits</dt><dd>{item.views}</dd></div><div><dt>Trade clicks</dt><dd>{item.clicks}</dd></div>
          <div><dt>Confirmed swaps</dt><dd>{item.swaps}</dd></div><div><dt>Trading wallets</dt><dd>{item.wallets}</dd></div>
        </dl>
        <div className="share-actions">
          <button className="button secondary" onClick={() => copy(urlFor(ref, false, undefined, item.id))}>Copy article link</button>
          <button className="button secondary" onClick={() => copy(embedFor(ref, item.id))}>Copy article embed</button>
          {market && <button className="button secondary" onClick={() => newsletterCard(market).catch((err) => setMessage({error:err.message}))}>Download card</button>}
        </div>
      </section>;
    })}
  </article>;
}

export function ReaderPortfolio({ wallet, marketLink, notify }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [claiming, setClaiming] = useState('');
  const load = useCallback(async () => {
    if (!wallet) return;
    setError(''); setBusy(true);
    try { setEntries(await chain.portfolio(wallet.publicKey)); }
    catch (err) { setError(chain.describeError(err)); }
    finally { setBusy(false); }
  }, [wallet]);
  useEffect(() => { void load(); }, [load]);
  async function claim(entry) {
    setClaiming(entry.address); setError('');
    try {
      const signature = await chain.marketAction(wallet, entry.address, 'claim');
      chain.saveReceipt('Claimed winnings', signature, entry.address);
      notify('Claimed winnings.', 'success', signature);
      await load();
    } catch (err) { setError(chain.describeError(err)); }
    finally { setClaiming(''); }
  }
  const sorted = [...(entries || [])].sort((a, b) => Number(Boolean(b.claimable)) - Number(Boolean(a.claimable)) || a.state.end - b.state.end);
  const open = sorted.filter((entry) => !entry.state.expired && !entry.state.winner).length;
  const waiting = sorted.filter((entry) => entry.state.expired && !entry.state.winner).length;
  const claimable = sorted.reduce((total, entry) => total + entry.claimable, 0);
  return <section className="wrap page feature-page">
    <header className="page-heading"><h1>Your portfolio</h1><p>Outcome shares, trading deadlines, and payouts for this wallet on Solana devnet.</p></header>
    {entries && <dl className="feature-stats portfolio-totals">
      <div><dt>Open positions</dt><dd>{open}</dd></div>
      <div><dt>Awaiting outcome</dt><dd>{waiting}</dd></div>
      <div><dt>Claimable test USDC</dt><dd>{chain.human(claimable)}</dd></div>
    </dl>}
    <button className="button secondary" onClick={load} disabled={busy || !wallet}>{busy ? 'Reading holdings…' : 'Refresh holdings'}</button>
    <Message error={error}/>
    {entries?.length === 0 && <div className="empty"><h2>No outcome shares yet</h2><a className="text-link" href="#/markets">Explore markets <Icon name="arrow" size={16}/></a></div>}
    {sorted.map((entry) => <article className="surface feature-row" key={entry.address}>
      <h2><a href={marketLink(entry)}>{chain.readName(entry.market)}</a></h2>
      <p>{entry.state.winner ? `${entry.state.winner.toUpperCase()} won` : `${entry.state.expired ? 'Closed' : 'Closes'} ${new Date(entry.state.end * 1000).toLocaleString()}`}</p>
      <dl className="feature-stats"><div><dt>YES shares</dt><dd>{chain.human(entry.yes)}</dd></div><div><dt>NO shares</dt><dd>{chain.human(entry.no)}</dd></div><div><dt>Claimable test USDC</dt><dd>{chain.human(entry.claimable)}</dd></div></dl>
      <div className="share-actions"><a className="button secondary" href={marketLink(entry)}>Open market</a>
        {entry.claimable > 0 && <button className="button primary" disabled={!!claiming} onClick={() => claim(entry)}>{claiming === entry.address ? 'Claiming…' : 'Claim winnings'}</button>}</div>
    </article>)}
  </section>;
}

export function useFollowAlerts(wallet, account) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const rows = snapshot?.wallet === account?.id ? snapshot?.rows || [] : [];
  const [desktopAlerts, setDesktopAlerts] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const generation = useRef(0);
  const load = useCallback(async (active = () => true) => {
    const sequence = ++generation.current;
    const current = () => sequence === generation.current && active();
    if (!account) { setSnapshot(null); return; }
    try {
      const { follows } = await feature('follows');
      const markets = await chain.getMarketList(follows.map(({market}) => market));
      const hasResolved = follows.some((item) => markets[item.market] && chain.marketState(markets[item.market]).winner);
      const positions = wallet && hasResolved ? await chain.portfolio(wallet.publicKey) : [];
      const holdings = new Map(positions.map((item) => [item.address, item]));
      const next = follows.map((item) => ({ ...item, state: markets[item.market], stage: markets[item.market] ? alertStage(markets[item.market], holdings.get(item.market)) : 0 }));
      if (current()) { setSnapshot({ wallet: account.id, rows: next }); setError(''); }
    } catch (err) {
      if (current()) setError(chain.describeError(err));
    }
  }, [wallet, account]);
  useEffect(() => {
    let active = true;
    const reload = () => { if (!document.hidden || desktopAlerts) void load(() => active); };
    reload();
    const interval = setInterval(reload, 60_000);
    document.addEventListener('visibilitychange', reload);
    return () => { active = false; clearInterval(interval); document.removeEventListener('visibilitychange', reload); };
  }, [load, desktopAlerts]);
  async function enableDesktopAlerts() {
    if (typeof Notification === 'undefined') return false;
    const allowed = await Notification.requestPermission() === 'granted';
    setDesktopAlerts(allowed);
    return allowed;
  }
  useEffect(() => {
    if (!account || !desktopAlerts || typeof Notification === 'undefined') return;
    for (const row of rows) {
      if (row.stage <= row.read_stage || !row.state) continue;
      const key = `oddstile.alert.${account.id}.${row.market}`;
      try {
        if (Number(localStorage.getItem(key)) >= row.stage) continue;
        const notice = new Notification(alertLabels[row.stage], { body: chain.readName(row.state), icon: '/favicon.svg', tag: key });
        notice.onclick = () => { window.focus(); location.hash = '#/alerts'; notice.close(); };
        localStorage.setItem(key, String(row.stage));
      } catch { /* Some mobile browsers require a service worker for system notifications. */ }
    }
  }, [rows, account, desktopAlerts]);
  async function update(action, market, stage) {
    await feature('follows', { action, market, stage });
    await load();
  }
  return { rows, error, load, update, desktopAlerts, enableDesktopAlerts, unread: rows.filter((row) => row.stage > row.read_stage).length };
}

export function FollowButton({ address, alerts, notify }) {
  const [busy, setBusy] = useState(false);
  const following = alerts.rows.some((row) => row.market === address);
  async function toggle() {
    setBusy(true);
    try { await alerts.update(following ? 'unfollow' : 'follow', address); }
    catch (err) { notify(err.message, 'error'); }
    finally { setBusy(false); }
  }
  return <button className="button secondary" aria-pressed={following} disabled={busy} onClick={toggle}>
    <Icon name="bell" size={17}/>{following ? 'Following market' : 'Follow market'}
  </button>;
}

const alertLabels = ['Trading is open', 'Trading closed', 'Outcome published', 'Winnings available to claim'];

export function ReaderAlerts({ alerts, marketLink }) {
  const [error, setError] = useState('');
  async function update(action, row) {
    setError('');
    try { await alerts.update(action, row.market, row.stage); }
    catch (err) { setError(err.message); }
  }
  return <section className="wrap page feature-page">
    <header className="page-heading"><h1>Market alerts</h1><p>Follow a market for updates when trading closes, an outcome is signed, or a payout becomes claimable. Updates appear here when OddsTile is open.</p></header>
    <div className="share-actions"><button className="button secondary" onClick={() => alerts.load()}>Refresh alerts</button>
      {typeof Notification !== 'undefined' && !alerts.desktopAlerts && <button className="button secondary" onClick={async () => {
        if (!await alerts.enableDesktopAlerts()) setError('Browser notification permission is unavailable. Your alerts still appear here.');
      }}>Enable desktop alerts</button>}</div>
    <Message error={error || alerts.error}/>
    {!alerts.rows.length && <div className="empty"><h2>No followed markets</h2><a className="text-link" href="#/markets">Find a market to follow <Icon name="arrow" size={16}/></a></div>}
    {alerts.rows.map((row) => <article className="surface feature-row" key={row.market}>
      <h2><a href={marketLink({address:row.market})}>{row.state ? chain.readName(row.state) : chain.trimAddress(row.market)}</a></h2>
      {!row.state || row.stage === 0 ? <p>{row.state ? alertLabels[0] : 'Market state unavailable'}</p> :
        <ol className="alert-timeline" aria-label="Market updates">
          <li>{alertLabels[1]}</li>
          {row.stage >= 2 && <li>{chain.marketState(row.state).winner?.toUpperCase()} won</li>}
          {row.stage === 3 && <li>{alertLabels[3]}</li>}
        </ol>}
      <div className="share-actions">
        <a className="button secondary" href={marketLink({address:row.market})}>{row.stage === 3 ? 'View payout' : 'Open market'}</a>
        {row.stage > row.read_stage && <button className="button secondary" onClick={() => update('read', row)}>Mark as read</button>}
        <button className="button secondary" onClick={() => update('unfollow', row)}>Unfollow</button>
      </div>
    </article>)}
  </section>;
}

export function EditorReview({ account, market, refData, marketLink }) {
  const { data, error, busy, load } = useFeatureRead(refData ? `reviews?market=${encodeURIComponent(refData.address)}` : 'reviews');
  const [form, setForm] = useState({ editor:'', side:'yes', url:'', explanation:'' });
  const [message, setMessage] = useState({});
  const [pending, setPending] = useState(false);
  const ownMarket = market?.authority.toBase58() === account.id;
  const editable = ownMarket && chain.marketState(market).expired && !chain.marketState(market).winner;

  async function propose(event) {
    event.preventDefault();
    setPending(true); setMessage({});
    try {
      await feature('reviews', { ...form, action:'propose', market:refData.address });
      setMessage({status:'Proposal sent to the assigned wallet’s Editor reviews. You can also share this market link.'});
      await load();
    } catch (err) { setMessage({error:err.message}); }
    finally { setPending(false); }
  }

  async function approve(review) {
    setPending(true); setMessage({});
    try {
      const signature = await signSessionMessage(account.id, review.message);
      await feature('reviews', {market:review.market, id:review.id, signature, action:'approve'});
      setMessage({status:'Approval recorded. The creator can now sign this outcome.'});
      await load();
    } catch (err) { setMessage({error:err.message}); }
    finally { setPending(false); }
  }

  const change = (event) => setForm({ ...form, [event.target.name]:event.target.value });
  if (!ownMarket && refData && !data?.reviews.length) return null;
  return <article className="surface market-info product-panel">
    <h2>Editor review</h2>
    <p>Optional second-person review. The assigned editor signs the exact proposal. The market authority still signs the Solana settlement.</p>
    <Message error={error} {...message}/>
    <button className="button secondary" disabled={busy || pending} onClick={load}>{busy ? 'Reading reviews…' : 'Refresh reviews'}</button>
    {data?.reviews.map((item) => <div className="feature-row" key={item.id}>
      <h3>{item.side.toUpperCase()} proposed · {item.approval ? 'Editor approved' : 'Awaiting editor'}</h3>
      <p>{item.explanation}</p>
      <p>Editor {chain.trimAddress(item.editor)}</p>
      <div className="share-actions"><a className="button secondary" href={item.url} target="_blank" rel="noreferrer">Open evidence <Icon name="up" size={15}/></a>
        {!refData && <a className="button secondary" href={marketLink({address:item.market})}>Open market</a>}
        {item.editor === account.id && !item.approval && <button className="button primary" disabled={pending} onClick={() => approve(item)}>Sign editor approval</button>}</div>
    </div>)}
    {editable && <details className="review-details"><summary>{data?.reviews.length ? 'Replace proposal and request approval again' : 'Request an editor review'}</summary>
      <form className="form-card feature-form" onSubmit={propose}>
        <label htmlFor="editor-address">Editor wallet address</label><input id="editor-address" name="editor" required value={form.editor} onChange={change}/>
        <label htmlFor="editor-side">Proposed outcome</label><select id="editor-side" name="side" value={form.side} onChange={change}><option value="yes">YES</option><option value="no">NO</option></select>
        <label htmlFor="editor-source">Evidence URL</label><input id="editor-source" name="url" type="url" required value={form.url} onChange={change}/>
        <label htmlFor="editor-explanation">Explanation</label><textarea id="editor-explanation" name="explanation" required value={form.explanation} onChange={change} rows={3}/>
        <button className="button primary" disabled={pending}>Request review</button>
      </form>
    </details>}
    {!refData && !busy && data?.reviews.length === 0 && <p className="field-help">No assigned or requested reviews.</p>}
  </article>;
}
