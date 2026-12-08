import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Brand, Icon } from './icons.jsx';
import showcase from './showcase.json';
import * as chain from './chain.js';
import { availableWallets, canSignWithSession, endSession, observeWallet, readSession, sessionWallet, signIn } from './account.js';

import { attributeSwap, feature, flushAttributions, newsletterCard, publisherSource, publisherVisit, recordVisit, templateChecks, templates } from './features.js';
import { EditorReview, FollowButton, PublisherAnalytics, ReaderAlerts, ReaderPortfolio, useFollowAlerts } from './product-panels.jsx';

const compact = new URLSearchParams(location.search).get('view') === 'embed';
const defaultForm = { name: '', rules: '', category: 'Community', duration: '86400', liquidity: '50' };

function route() {
  const [page, address, signature, side] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: page || 'home', address, signature: signature || undefined, side };
}

function marketLink(ref, side) { return `#/market/${ref.address}${ref.signature || side ? `/${ref.signature || ''}` : ''}${side ? `/${side}` : ''}`; }
function proofLink(ref) { return marketLink(ref).replace('#/market/', '#/proof/'); }
function absoluteMarket(ref, embed = false, side, source, visit) {
  const url = new URL(location.pathname, location.origin);
  if (embed) url.searchParams.set('view', 'embed');
  if (source) url.searchParams.set('source', source);
  if (visit) url.searchParams.set('visit', visit);
  url.hash = marketLink(ref, side);
  return url.href;
}
function clipCode(ref, source) {
  return `<iframe src="${absoluteMarket(ref, true, undefined, source).replaceAll('&', '&amp;')}" title="OddsTile prediction market" width="100%" height="650" style="max-width:480px;border:0;border-radius:18px" loading="lazy"></iframe>`;
}

function countdown(end) {
  const diff = Math.max(0, end - chain.nowSeconds());
  if (diff === 0) return 'Trading closed';
  const days = Math.floor(diff / 86400);
  const hours = Math.floor(diff / 3600) % 24;
  const minutes = Math.floor(diff / 60) % 60;
  return days ? `${days}d ${hours}h left` : hours ? `${hours}h ${minutes}m left` : `${minutes}m ${diff % 60}s left`;
}

function copyText(value) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.append(input);
  input.select();
  const ok = document.execCommand('copy');
  input.remove();
  if (!ok) throw new Error('Clipboard access is unavailable. Select and copy the text manually.');
}

function Status({ children, className = '' }) { return <span className={`status-pill ${className}`}><i />{children}</span>; }

function Header({ current, account, wallet, onWallet, unread }) {
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [current]);
  return <header className="site-header">
    <div className="wrap nav-row">
      <a className="brand" aria-label="OddsTile home" href="#/"><Brand /></a>
      <button className="menu-button button secondary" type="button" aria-expanded={menu} aria-label={menu ? 'Close navigation' : 'Open navigation'} onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'} /></button>
      <nav aria-label="Main navigation" className={menu ? 'nav open' : 'nav'}>
        <a href="#/markets" aria-current={current === 'markets' || current === 'market' ? 'page' : undefined}>Markets</a>
        <a href="#/studio" aria-current={current === 'studio' ? 'page' : undefined}>Creator studio</a>
        {account ? <><a href="#/portfolio" aria-current={current === 'portfolio' ? 'page' : undefined}>Portfolio</a><a href="#/alerts" aria-current={current === 'alerts' ? 'page' : undefined}><Icon name="bell" size={16}/> Alerts{unread ? ` (${unread})` : ''}</a></> : <a href="#/guide" aria-current={current === 'guide' ? 'page' : undefined}>How it works</a>}
      </nav>
      {account ? <button className="button secondary wallet-button connected-wallet" onClick={onWallet}><Icon name="wallet" size={17}/><span>{wallet ? chain.trimAddress(wallet.publicKey.toBase58()) : 'Account'}</span></button> : <a className="button secondary wallet-button" href="#/login">Sign in</a>}
    </div>
  </header>;
}

function Footer() {
  return <footer className="site-footer"><div className="wrap foot-row">
    <a className="brand" href="#/" aria-label="OddsTile home"><Brand /></a>
    <span>Solana devnet · Test funds only</span>
    <a href="#/pilot">Publisher pilot</a>
  </div></footer>;
}

function PreviewTile({ market, error, retry }) {
  const state = market && chain.marketState(market);
  const price = state && Math.round(state.price * 100);
  return <article className="preview-tile">
    <div className="tile-top"><span><Icon name="tiles" size={16}/> ODDS TILE</span><Status>{error ? 'Read interrupted' : !state ? 'Reading devnet' : state.resolved ? 'Resolved' : state.expired ? 'Closed' : 'Live devnet'}</Status></div>
    {error ? <div className="preview-wait"><p>Live odds are unavailable.</p><button className="text-link" onClick={retry}>Retry connection</button></div> : !state ? <p className="preview-wait" role="status">Loading the featured market…</p> : <>
      <p className="preview-question">{chain.readName(market)}</p>
      {state.resolved ? <a className="text-link" href={proofLink(showcase)}>{state.winner ? `${state.winner.toUpperCase()} won` : 'Market settled'} · View proof <Icon name="arrow" size={14}/></a> : <>
        <div className="preview-bar" aria-hidden="true"><i style={{ transform: `scaleX(${price / 100})` }}/></div>
        <div className="preview-outcomes">{['yes', 'no'].map((side) => <a key={side} className={side} href={marketLink(showcase, side)}><span>{side.toUpperCase()}</span><strong>{side === 'yes' ? price : 100 - price}¢</strong></a>)}</div>
      </>}
    </>}
  </article>;
}

function Home() {
  const info = useMarket(showcase);
  const [panel, setPanel] = useState('rules');
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 2600);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copyEmbed() {
    try { await copyText(clipCode(showcase)); setFeedback('Embed code copied'); }
    catch { setFeedback('Select the code above to copy it.'); }
  }
  return <>
    <section className="wrap hero">
      <div className="hero-copy">
        <span className="overline"><span className="inline-tile"/> Prediction markets for publishers</span>
        <h1>Let readers take<br className="wide"/> <em>a side.</em></h1>
        <p>Turn a question your readers care about into a live YES or NO market. Set the rules once, embed it anywhere that supports iframes, and share a result readers can verify.</p>
        <div className="hero-actions"><a className="button primary" href="#/studio">Create a market <Icon name="arrow"/></a><a className="button secondary" href={marketLink(showcase)}>View featured tile</a></div>
        <div className="hero-network"><i/> Solana devnet <span>·</span> Test funds only</div>
      </div>
      <div className="hero-visual">
        <div className="art-orbit orbit-one" aria-hidden="true"/><div className="art-orbit orbit-two" aria-hidden="true"/>
        <span className="art-spark spark-one" aria-hidden="true"><Icon name="spark" size={34}/></span><span className="art-spark spark-two" aria-hidden="true"><Icon name="spark" size={23}/></span>
        <img className="mascot" src="/mascot.webp" alt="Pip, a green frog leaning on a stack of prediction tiles" width="960" height="960" fetchPriority="high"/>
        <span className="art-caption" aria-hidden="true">PIP / ODDSTILE</span>
        <div className="hero-preview"><PreviewTile market={info.market} error={info.error} retry={async () => info.loadRules(await info.refresh())}/></div>
      </div>
    </section>
    <section className="wrap home-workflow" aria-labelledby="workflow-title">
      <div className="home-section-copy"><span className="overline"><span className="inline-tile"/> Publisher workflow</span><h2 id="workflow-title">From question to published result.</h2><p>Run a market alongside a story and show readers how it was settled.</p></div>
      <ol className="steps home-steps">
        <li><span className="step-icon"><Icon name="tiles" size={23}/></span><h3>Set the rules</h3><p>Choose a measurable question, a trading deadline, and the source you’ll use to decide YES or NO. Fund the opening pool with test USDC.</p></li>
        <li><span className="step-icon yellow"><Icon name="code" size={23}/></span><h3>Embed the market</h3><p>Paste an iframe into an HTML block, or share a direct link. Readers can compare live odds and preview a trade before opening their wallet.</p></li>
        <li><span className="step-icon pink"><Icon name="check" size={23}/></span><h3>Publish the outcome</h3><p>After trading closes, sign the result with your source and explanation. Readers can verify the transaction and redeem winning shares.</p></li>
      </ol>
    </section>
    <section className="wrap publisher" aria-labelledby="publisher-title">
      <div className="publisher-copy">
        <div className="step-icon"><Icon name="code" size={25}/></div>
        <h2 id="publisher-title">One market,<br/><em>on your page.</em></h2>
        <p>Check the featured tile’s settlement rules, or copy its embed into an HTML block on your site. Each copy reads the same market on Solana.</p>
        <a className="text-link" href={proofLink(showcase)}>View market proof <Icon name="up" size={15}/></a>
      </div>
      <div className="publisher-desk">
        <div className="desk-switch" role="group" aria-label="Publisher tools">{[['rules','Settlement rules'],['embed','Embed code']].map(([id,label]) => <button key={id} aria-pressed={id === panel} onClick={() => {setPanel(id); setFeedback('');}}>{label}</button>)}<span aria-hidden="true" style={{transform:panel === 'embed' ? 'translateX(100%)' : 'none'}}/></div>
        <div className="desk-panel" key={panel}>
          {panel === 'rules' ? <>
            <h3>{info.market ? chain.readName(info.market) : 'Featured market'}</h3>
            <p>{info.rules?.rules || info.rulesError || info.error || (info.rulesPending ? 'Reading the creation receipt…' : 'The creation receipt has no verified settlement rules.')}</p>
            {info.rules?.signature ? <a className="text-link" href={chain.explorer(info.rules.signature)} target="_blank" rel="noreferrer">Signed creation receipt <Icon name="up" size={14}/></a> : (info.rulesError || info.error) && <button className="text-link" onClick={async()=>info.loadRules(await info.refresh())}>Retry verification</button>}
          </> : <>
            <label className="sr-only" htmlFor="home-embed">Market embed code</label><textarea id="home-embed" readOnly spellCheck="false" value={clipCode(showcase)} onFocus={(e)=>e.target.select()}/>
            <button className="button primary" onClick={copyEmbed}><Icon name={feedback === 'Embed code copied' ? 'check' : 'copy'} size={16}/>{feedback || 'Copy embed code'}</button>
            <span className="sr-only" role="status">{feedback}</span>
          </>}
        </div>
      </div>
    </section>
    <section className="wrap home-evidence" aria-labelledby="home-evidence-title">
      <div className="home-section-copy">
        <span className="overline"><span className="inline-tile"/> Public market proof</span>
        <h2 id="home-evidence-title">Give readers a record they can check.</h2>
        <p>Every tile points to the same market. Its public proof shows the original rules, the creator’s signed outcome, and the trades behind the numbers.</p>
        <a className="button secondary" href={proofLink(showcase)}>Open the featured market proof <Icon name="up" size={16}/></a>
      </div>
      <dl className="home-evidence-list">
        <div><Icon name="link" size={20}/><dt>Creation receipt</dt><dd>Original question and rules, tied to the creator’s Solana wallet.</dd></div>
        <div><Icon name="chart" size={20}/><dt>Trading activity</dt><dd>Swaps, test USDC volume, pm-AMM fees, and returning wallet counts.</dd></div>
        <div><Icon name="check" size={20}/><dt>Settlement and payouts</dt><dd>Signed result, source link, and redemption receipts when available.</dd></div>
      </dl>
    </section>
    <section className="wrap home-faq" aria-labelledby="home-faq-title">
      <div className="home-section-copy"><h2 id="home-faq-title">Before you publish</h2><p>What publishers and readers need to get started.</p><a className="text-link" href="#/guide">Read the quick guide <Icon name="arrow" size={15}/></a></div>
      <div className="guide-list">
        <details><summary>Where can I embed a market?<Icon name="down"/></summary><p>Use any page that allows iframes. For email newsletters and sites that strip iframes, share the direct market link or link to an article that contains the tile.</p></details>
        <details><summary>Do readers need a wallet?<Icon name="down"/></summary><p>Anyone can view an embedded tile and estimate a trade. Readers connect Phantom or Solflare to sign trades and redeem winning shares.</p></details>
        <details><summary>What funds does the demo use?<Icon name="down"/></summary><p>It runs on Solana devnet. Test USDC is the trading collateral and devnet SOL pays network fees and account rent. Both faucets are linked in the wallet menu.</p></details>
      </div>
    </section>
    <section className="wrap lower-cta"><div><h2>Try it in your next story.</h2><p>Use the publisher pilot to run a market with your own question and readers.</p></div><a className="button primary" href="#/pilot">Start a publisher pilot <Icon name="arrow"/></a></section>
  </>;
}

function useMarket(ref) {
  const [market, setMarket] = useState(null);
  const [rules, setRules] = useState(null);
  const [error, setError] = useState('');
  const [rulesError, setRulesError] = useState('');
  const [rulesPending, setRulesPending] = useState(true);
  const address = ref?.address;
  const signature = ref?.signature;
  const refresh = useCallback(async () => {
    if (!address) return null;
    try {
      const [next] = await Promise.all([chain.getMarket(address), chain.syncChainClock()]);
      setMarket(next);
      setError('');
      return next;
    } catch (error) { setError(chain.describeError(error)); return null; }
  }, [address]);
  const loadRules = useCallback(async (current) => {
    if (!current || !address) return;
    setRulesPending(true);
    try {
      setRules(await chain.getRules({ address, signature }, current));
      setRulesError('');
    } catch (error) { setRulesError(chain.describeError(error)); }
    finally { setRulesPending(false); }
  }, [address, signature]);
  useEffect(() => {
    if (!address) return;
    let active = true;
    let loadedRules = false;
    let running = false;
    async function poll() {
      if (running) return;
      running = true;
      try {
        const current = await refresh();
        if (active && current && !loadedRules) {
          loadedRules = true;
          await loadRules(current);
        }
      } finally { running = false; }
    }
    void poll();
    const id = setInterval(() => { if (!document.hidden) void poll(); }, 20000);
    return () => { active = false; clearInterval(id); };
  }, [address, refresh, loadRules]);
  return { market, rules, error, rulesError, rulesPending, refresh, loadRules };
}

function PageHeading({ tag, title, children }) {
  return <div className="page-heading"><span className="overline"><span className="inline-tile"/>{tag}</span><h1>{title}</h1><p>{children}</p></div>;
}

function LedgerList({ kind, address }) {
  const [records, setRecords] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const generation = React.useRef(0);
  const load = useCallback(async (before) => {
    const sequence = ++generation.current;
    setBusy(true); setError('');
    try {
      const page = kind === 'directory' ? await chain.directoryPage(before)
        : kind === 'activity' ? await chain.walletActivity(address, before)
        : { items: await chain.createdMarkets(address), before: null };
      if (generation.current !== sequence) return;
      setRecords((old) => before ? [...old, ...page.items] : page.items);
      setCursor(page.before);
    } catch (err) { if (sequence === generation.current) setError(chain.describeError(err)); }
    finally { if (sequence === generation.current) setBusy(false); }
  }, [kind, address]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  const local = kind === 'directory' ? [showcase, ...chain.trackedMarkets()] : kind === 'created' ? chain.receipts().filter((entry) => entry.label === 'Created market') : [];
  const markets = new Map();
  for (const ref of [...records, ...local]) {
    if (ref.address && (!markets.has(ref.address) || (!markets.get(ref.address).signature && ref.signature))) markets.set(ref.address, ref);
  }
  return <div className="ledger-list">
    {kind === 'activity' ? <div className="surface activity-card"><h2>Wallet activity</h2><p>Transactions for this address on Solana devnet.</p>
      {records.length > 0 && <ul>{records.map((entry) => <li key={entry.signature}><span>{entry.label}{entry.time && <small>{new Date(entry.time).toLocaleString()}</small>}</span><a className="text-link" href={chain.explorer(entry.signature)} target="_blank" rel="noreferrer">Receipt <Icon name="up" size={15}/></a></li>)}</ul>}
    </div> : markets.size > 0 && <MarketList refs={[...markets.values()]}/>}
    {busy && <p className="field-help" role="status">Reading Solana devnet…</p>}
    {error && <Notice notice={{ text:error, type:'error' }}/>}
    {!error && !busy && !records.length && !markets.size && <p className="field-help">{kind === 'activity' ? 'This wallet has no devnet transactions.' : 'No markets found for this wallet.'}</p>}
    {(error || cursor) && <button className="button secondary activity-button" disabled={busy} onClick={() => load(cursor)}>{error ? 'Retry' : 'Load more'}</button>}
  </div>;
}

function Markets() {
  const [filter, setFilter] = useState('');
  return <section className="wrap page"><PageHeading tag="Market directory" title="Explore markets">Try the featured test market, revisit a tile you’ve opened, or paste a market address.</PageHeading>
    <form className="address-search" onSubmit={(event) => { event.preventDefault(); if (!filter.trim()) return; try { const url = new URL(filter.trim(), location.href); const parts = url.hash.split('/'); const address = parts[1] === 'market' ? parts[2] : filter.trim(); location.hash = marketLink({ address: encodeURIComponent(address), signature: parts[1] === 'market' ? parts[3] : null }); } catch { location.hash = marketLink({ address: encodeURIComponent(filter.trim()) }); } }}><label className="sr-only" htmlFor="market-search">Market link or address</label><input id="market-search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Paste a market link or Solana address" required/><button className="button primary">Open market <Icon name="arrow"/></button></form>
    <LedgerList kind="directory"/>
  </section>;
}

function MarketList({ refs }) {
  const [markets, setMarkets] = useState(null);
  const [error, setError] = useState('');
  const addresses = refs.map((ref) => ref.address).join(',');
  const generation = React.useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await chain.getMarketList(addresses.split(','));
      if (request === generation.current) { setMarkets(next); setError(''); }
    } catch (error) { if (request === generation.current) setError(chain.describeError(error)); }
  }, [addresses]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  return <div className="market-list">{error && <div><Notice notice={{ text: error, type: 'error' }}/><button className="button secondary activity-button" onClick={load}>Retry</button></div>}{refs.map((ref) => <MarketRow key={ref.address} refData={ref} market={markets?.[ref.address]} missing={markets?.[ref.address] === null}/>)}</div>;
}

function MarketRow({ refData, market, missing }) {
  const state = market && chain.marketState(market);
  return <article className="market-row"><div className="step-icon"><Icon name="tiles" size={21}/></div><div className="market-row-main"><h3><a href={marketLink(refData)}>{market ? chain.readName(market) : chain.trimAddress(refData.address)}</a></h3><p>{state ? state.winner ? `Resolved ${state.winner.toUpperCase()}` : countdown(state.end) : missing ? 'Market unavailable' : 'Reading devnet…'}</p></div>{state && <span className="price-sticker">{Math.round(state.price * 100)}% YES</span>}<a href={marketLink(refData)} className="button secondary" aria-label="Open market"><Icon name="arrow"/></a></article>;
}

function Notice({ notice }) {
  if (!notice) return null;
  return <div className={`notice ${notice.type || 'success'}`} role={notice.type === 'error' ? 'alert' : 'status'}>
    {notice.type !== 'error' && <Icon name="check" size={17}/>}<span>{notice.text}</span>{notice.signature && <a href={chain.explorer(notice.signature)} target="_blank" rel="noreferrer">Receipt <Icon name="up" size={14}/></a>}
  </div>;
}

function WalletDialog({ account, wallet, funds, busy, fund, dialogRef, notify, notice, syncBalance, signOut }) {
  return <dialog ref={dialogRef} className="wallet-dialog" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <div className="dialog-inner"><div className="dialog-top"><div className="step-icon"><Icon name="wallet" size={24}/></div><form method="dialog"><button className="button secondary icon-only" aria-label="Close wallet"><Icon name="close"/></button></form></div>
    <h2>Your wallet</h2><p>Use test USDC for shares and devnet SOL for network fees. Copy your wallet address for the SOL faucet.</p>
    <div className="wallet-funds"><span><small>Test USDC</small><strong>{funds ? chain.human(funds.usdc) : '—'}</strong></span><span><small>Devnet SOL</small><strong>{funds ? funds.sol.toFixed(4) : '—'}</strong></span></div>
    {wallet && <><button className="button secondary address-button" onClick={async () => { try { await copyText(wallet.publicKey.toBase58()); notify('Wallet address copied.'); } catch (error) { notify(chain.describeError(error), 'error'); } }}><Icon name="copy" size={16}/>{chain.trimAddress(wallet.publicKey.toBase58())}</button> <button className="button secondary address-button" onClick={() => syncBalance(wallet)}>Refresh</button></>}
    <button className="button primary full" onClick={() => fund(true)} disabled={busy}>{busy ? 'Requesting funds…' : 'Request test USDC'}</button>
    <a className="text-link" href="https://faucet.solana.com/" target="_blank" rel="noreferrer">Solana devnet SOL faucet <Icon name="up" size={15}/></a>
    <button className="button secondary full account-signout" onClick={signOut}>Sign out</button>
    <Notice notice={notice}/>
    </div></dialog>;
}

function Studio({ account, wallet, funds, busy, ensureWallet, fund, notify, refreshWallet }) {
  const [form, setForm] = useState(defaultForm);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('create');
  const checks = templateChecks(form.name, form.rules);
  const [template, setTemplate] = useState('');
  const namesize = new TextEncoder().encode(form.name.trim()).length;
  const ruleSize = new TextEncoder().encode(`OddsTile/1:${JSON.stringify({ rules: form.rules.trim(), category: form.category })}`).length;
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  async function submit(event) {
    event.preventDefault();
    if (publishing || busy) return;
    setError('');
    setPublishing(true);
    try {
      if (!checks.ready || chain.rawAmount(form.liquidity) < 5_000_000) throw new Error('Complete the question and rules, replace any bracketed placeholders, and enter at least 5 test USDC.');
      if (namesize > 64 || ruleSize > 260) throw new Error('Shorten your question or resolution rules.');
      const signer = await ensureWallet();
      let available = await chain.balances(signer);
      if (!available.usdc && !available.sol) {
        await fund(true, signer);
        available = await chain.balances(signer);
      }
      if (available.usdc < chain.rawAmount(form.liquidity)) throw new Error('Your wallet does not have enough test USDC. Request funds or lower the starting liquidity.');
      if (available.sol < .043) throw new Error('Market creation needs about 0.043 devnet SOL for account rent. Use the Solana faucet, then publish again.');
      const ref = await chain.createMarket(signer, form);
      notify('Market published.', 'success', ref.signature);
      void refreshWallet(signer);
      location.hash = marketLink(ref);
    } catch (error) { setError(chain.describeError(error)); }
    finally { setPublishing(false); }
  }
  return <section className="wrap page"><PageHeading tag="Creator studio" title="Make it a market.">Set your question and resolution rules, then publish a tile you can share anywhere.</PageHeading>
    <div className="segmented studio-tabs" aria-label="Studio view"><button aria-pressed={tab === 'create'} onClick={() => setTab('create')}>Create a market</button><button aria-pressed={tab === 'markets'} onClick={() => setTab('markets')}>Your markets</button><button aria-pressed={tab === 'activity'} onClick={() => setTab('activity')}>Activity</button><button aria-pressed={tab === 'analytics'} onClick={() => setTab('analytics')}>Analytics</button><button aria-pressed={tab === 'reviews'} onClick={() => setTab('reviews')}>Editor reviews</button></div>
    {tab === 'create' && <div className="studio-grid"><form className="surface form-card" onSubmit={submit}>
      <div className="feature-inline">
        <label htmlFor="market-template">Market template</label>
        <div><select id="market-template" value={template} onChange={(event) => setTemplate(event.target.value)}><option value="">Choose a template</option>{templates.map((item, index) => <option value={index} key={item.name}>{item.name}</option>)}</select>
        <button type="button" className="button secondary" disabled={!template} onClick={() => {
          const chosen = templates[Number(template)];
          setForm({ ...form, name: chosen.question, rules: chosen.rules, category: chosen.category });
          setError('');
        }}>Use template</button></div>
      </div>
      <label htmlFor="question">Market question <small>{namesize}/64 bytes</small></label><input id="question" name="name" value={form.name} onChange={change} placeholder="Will our newsletter reach 1,000 subscribers?" required autoComplete="off"/>
      <label htmlFor="rules">Resolution rules <small>{Math.max(0, 260 - ruleSize)} bytes left</small></label><textarea id="rules" name="rules" value={form.rules} onChange={change} rows="4" required placeholder="Name the source, what qualifies as YES, and what happens if the evidence is missing."/>
      <div className="form-grid"><div><label htmlFor="category">Topic</label><select id="category" name="category" value={form.category} onChange={change}>{chain.CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></div><div><label htmlFor="duration">Trading window</label><select id="duration" name="duration" value={form.duration} onChange={change}><option value="340">5 min 40 sec</option><option value="3600">1 hour</option><option value="86400">1 day</option><option value="604800">7 days</option><option value="2592000">30 days</option></select></div></div>
      <label htmlFor="liquidity">Starting liquidity <small>Test USDC</small></label><input id="liquidity" name="liquidity" inputMode="decimal" value={form.liquidity} onChange={change} required/><p className="field-help">Use at least 5 test USDC. Your wallet will be the resolution authority.</p>
      <details className="builder-preview"><summary>Preview your tile</summary>
        <div className="preview-tile"><p className="preview-question">{form.name.trim() || 'Your market question'}</p><p>{form.rules.trim() || 'Your settlement rules appear here.'}</p></div>
      </details>
      <ul className="builder-checks" aria-label="Publishing checks"><li>{checks.ready ? 'Question and rules filled in' : 'Complete both fields and replace bracketed text'}</li><li>{checks.hasOutcome ? 'Outcome named in the rules' : 'Use YES or NO to describe the outcome'}</li><li>{checks.hasSource ? 'Possible evidence source named' : 'Name the evidence source readers can check'}</li></ul>
      <Notice notice={error ? { text: error, type: 'error' } : null}/>
      <button className="button primary full" disabled={publishing || busy || namesize > 64 || ruleSize > 260}>{publishing ? 'Publishing on devnet…' : 'Publish market'}<Icon name="arrow"/></button>
    </form><aside className="surface studio-aside"><div className="step-icon yellow"><Icon name="wallet" size={25}/></div><h2>Creator wallet</h2><p>Request test USDC here for starting liquidity. Use the SOL faucet below for network fees and account rent.</p><div className="aside-balance"><span>Test USDC</span><strong>{funds ? chain.human(funds.usdc) : '—'}</strong></div><div className="aside-balance"><span>Devnet SOL</span><strong>{funds ? funds.sol.toFixed(4) : '—'}</strong></div><button className="button secondary full" disabled={busy || publishing} onClick={() => fund(true).catch(() => {})}>{busy ? 'Requesting funds…' : 'Request test USDC'}</button><a className="text-link" href="https://faucet.solana.com/" target="_blank" rel="noreferrer">Solana devnet SOL faucet <Icon name="up" size={15}/></a></aside></div>}
    {tab === 'markets' && <LedgerList key={account.id + '-markets'} kind="created" address={account.id}/>}
    {tab === 'activity' && <LedgerList key={account.id + '-activity'} kind="activity" address={account.id}/>}
    {tab === 'analytics' && <PublisherAnalytics urlFor={absoluteMarket} embedFor={clipCode} copyText={copyText}/>}
    {tab === 'reviews' && <EditorReview account={account} marketLink={marketLink}/>}
  </section>;
}

function Trade({ refData, info, account, wallet, fund, notify, ensureWallet, refreshWallet, initialSide, openWalletDialog }) {
  const { market, rules, refresh } = info;
  const [side, setSide] = useState(initialSide === 'no' ? 'no' : 'yes');
  const [mode, setMode] = useState('buy');
  const [amount, setAmount] = useState('5');
  const [position, setPosition] = useState(null);
  const [pending, setPending] = useState(false);
  const [phase, setPhase] = useState('');
  const [submittedQuote, setSubmittedQuote] = useState(null);
  const [error, setError] = useState('');
  const [confirmSide, setConfirmSide] = useState('');
  const [evidence, setEvidence] = useState({ url: '', explanation: '' });
  const [approvedProposal, setApprovedProposal] = useState(null);
  async function refreshProposal() {
    const { reviews } = await feature(`reviews?market=${encodeURIComponent(refData.address)}`);
    setApprovedProposal(reviews[0] || null);
  }
  const [, updateTime] = useState(0);
  const state = chain.marketState(market);
  const input = chain.rawAmount(amount);
  const isCreator = wallet?.publicKey.equals(market.authority);
  const estimate = submittedQuote || chain.quote(market, side, mode, input, isCreator);
  const winningAmount = state.winner && position?.[state.winner];
  const price = Math.round(state.price * 100);
  const verifiedRef = { ...refData, signature: rules?.signature };
  const available = mode === 'buy' ? position?.usdc : position?.[side];
  const sideLabel = side.toUpperCase();
  const opposite = side === 'yes' ? 'NO' : 'YES';
  const inputUnit = mode === 'buy' ? 'test USDC' : `${sideLabel} shares`;
  const outputUnit = mode === 'sell' ? 'test USDC' : `${mode === 'switch' ? opposite : sideLabel} shares`;
  const tradeLabel = mode === 'switch' ? `Switch ${sideLabel} to ${opposite}` : `${mode === 'buy' ? 'Buy' : 'Sell'} ${sideLabel}`;
  const quickAmounts = mode === 'buy' ? [1e6, 5e6, 25e6].map((value) => ({ label: chain.human(value), value }))
    : [{ label: '25%', value: Math.floor(available / 4) }, { label: '50%', value: Math.floor(available / 2) }];
  quickAmounts.push({ label: 'Max', value: Math.min(available, 999_999_999_999) });
  const invalidAmount = amount !== '' && !input;
  const autoFunding = position?.usdc === 0 && position.sol === 0 && mode === 'buy';
  const exceedsBalance = !autoFunding && typeof available === 'number' && estimate?.debit > available;
  const quoteIssue = invalidAmount ? 'Enter a positive amount with up to six decimal places.'
    : exceedsBalance ? `Available balance is too low in ${inputUnit}.`
    : input > 0 && !estimate ? 'A quote is unavailable for this amount.' : '';

  useEffect(() => {
    if (!wallet) return;
    let active = true;
    chain.balances(wallet, market).then((next) => { if (active) setPosition(next); }).catch((error) => { if (active) setError(chain.describeError(error)); });
    return () => { active = false; };
  }, [market, wallet]);

  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) updateTime((value) => value + 1); }, 1000);
    return () => clearInterval(timer);
  }, []);

  async function transact(action) {
    if (pending || (action === 'trade' && !estimate)) return;
    setPending(true);
    setPhase('prepare');
    if (action === 'trade') setSubmittedQuote(estimate);
    setError('');
    try {
      const signer = await ensureWallet();
      let current = await chain.balances(signer, market);
      if (action === 'trade' && mode === 'buy' && !current.sol && !current.usdc) {
        await fund(false, signer);
        current = await chain.balances(signer, market);
      }
      if (!current.sol) throw new Error('This wallet needs devnet SOL for transaction fees. Open the wallet menu and use the Solana devnet SOL faucet.');
      if (action === 'trade' && current[mode === 'buy' ? 'usdc' : side] < estimate.debit) throw new Error(mode === 'buy' ? 'Insufficient test USDC. Lower the amount or request test funds.' : 'You do not have enough shares on this side.');
      let settlementEvidence = evidence;
      if (action === 'resolve') {
        const { reviews } = await feature(`reviews?market=${encodeURIComponent(refData.address)}`);
        const [proposal] = reviews;
        if (proposal && (!proposal.approval || proposal.side !== confirmSide)) throw new Error('Wait for the assigned editor to approve this outcome, then try again.');
        if (proposal && proposal.id !== approvedProposal?.id) {
          setApprovedProposal(proposal);
          throw new Error('The editor proposal changed. Review the updated evidence before signing.');
        }
        if (proposal) settlementEvidence = { url: proposal.url, explanation: proposal.explanation };
        else chain.settlementMemo(evidence.url, evidence.explanation);
      }
      if (action === 'trade') recordVisit(refData.address, 'click');
      const signature = action === 'trade'
        ? await chain.swap(signer, refData.address, side, mode, input, estimate.min, publisherSource, setPhase)
        : await chain.marketAction(signer, refData.address, action, confirmSide, settlementEvidence, setPhase);
      if (action === 'trade') void attributeSwap(account.id, refData.address, signature).catch((error) => {
        const message = [400, 404].includes(error.status) ? 'Trade confirmed. This article link could not be credited.' : 'Trade confirmed. Article attribution will retry.';
        notify(message, 'error', signature);
      });
      const labels = { trade: mode === 'switch' ? `Switched ${sideLabel} to ${opposite}` : `${mode === 'buy' ? 'Bought' : 'Sold'} ${sideLabel}`, resolve: `Resolved ${confirmSide.toUpperCase()}`, claim: 'Claimed winnings', residuals: 'Claimed pool residuals' };
      chain.trackMarket(verifiedRef, account);
      chain.saveReceipt(labels[action], signature, refData.address, account);
      notify(`${labels[action]}.`, 'success', signature);
      setConfirmSide('');
      await refresh();
      const position = await chain.balances(signer, market).catch(() => null);
      if (position) setPosition(position);
      void refreshWallet(signer);
    } catch (error) { setError(chain.describeError(error)); if (action === 'trade') await refresh(); }
    finally { setSubmittedQuote(null); setPending(false); setPhase(''); }
  }

  return <div className="surface trading-card">
    <div className="tile-top"><span><Icon name="tiles" size={17}/> ODDS TILE</span><Status>{state.resolved ? 'Resolved' : state.expired ? 'Closed' : 'Devnet'}</Status></div>
    {compact && <><h1>{chain.readName(market)}</h1><details className="inline-rules"><summary>Resolution rules</summary><p>{rules?.rules || 'No verified OddsTile rules are attached to this market.'}</p></details></>}
    {!state.resolved && <><div className="odds-labels"><span>YES {price}¢</span><span>NO {100 - price}¢</span></div><div className="preview-bar" aria-hidden="true"><i style={{ transform: `scaleX(${price / 100})` }}/></div></>}
    {!state.expired && !state.resolved && <form className="trade-ticket" onSubmit={(event) => { event.preventDefault(); if (estimate && !exceedsBalance) transact('trade'); }}>
      <div className="segmented trade-mode" role="group" aria-label="Trade mode">
        {[['buy', 'Buy'], ['sell', 'Sell'], ['switch', 'Switch']].map(([value, label]) => <button type="button" disabled={pending} aria-pressed={mode === value} key={value} onClick={() => {
          if (mode !== value) { setMode(value); setError(''); if (mode === 'buy' || value === 'buy') setAmount(value === 'buy' ? '5' : ''); }
        }}>{label}</button>)}
      </div>
      <fieldset className="ticket-side">
        <legend>{mode === 'switch' ? 'Switch from' : 'Outcome'}</legend>
        <div className="trade-sides">{['yes', 'no'].map((value) => <button type="button" disabled={pending} className={value} aria-pressed={side === value} key={value} onClick={() => { setSide(value); setError(''); }}>{value.toUpperCase()}</button>)}</div>
      </fieldset>
      <div className="input-top"><label htmlFor="trade-amount">Amount</label>{typeof available === 'number' && <span>Available {chain.human(available)}</span>}</div>
      <div className="amount-input">
        <input id="trade-amount" disabled={pending} aria-label="Trade amount" value={amount} onChange={(event) => {setAmount(event.target.value); setError('');}} inputMode="decimal" autoComplete="off" aria-invalid={invalidAmount || exceedsBalance || undefined} aria-describedby={quoteIssue ? 'trade-amount-feedback' : undefined} required/>
        <span>{inputUnit}</span>
      </div>
      <div className="quick-amounts" role="group" aria-label="Preset trade amounts">
        {quickAmounts.map(({label,value}) => <button type="button" className="button secondary" disabled={pending || !Number.isFinite(value) || value < 1} key={label} onClick={() => {
          setAmount((value / 1e6).toFixed(6).replace(/\.?0+$/, ''));
          setError('');
        }}>{label}</button>)}
      </div>
      <div className="trade-quote">
        <div className="quote-line"><span>Estimated output</span><strong>{estimate ? `${chain.human(estimate.out)} ${outputUnit}` : '—'}</strong></div>
        {estimate && <div className="quote-line minor"><span>Minimum received</span><span>{chain.human(estimate.min)} {outputUnit}</span></div>}
        {estimate && <div className="quote-line minor"><span>pm-AMM fee</span><span>{estimate.fee ? `${chain.human(estimate.fee)} test USDC` : '0 test USDC'}</span></div>}
        {estimate && estimate.debit < input && <div className="quote-line minor"><span>Wallet debit</span><span>{chain.human(estimate.debit)} test USDC</span></div>}
      </div>
      {quoteIssue && <p id="trade-amount-feedback" className="field-help" role="status">{quoteIssue}</p>}
      {mode === 'switch' && <p className="field-help">Swap one outcome share for the other in one transaction.</p>}
      <button className="button primary full" disabled={pending || !estimate || exceedsBalance}>{pending ? (phase === 'approval' ? 'Approve in your wallet…' : phase === 'confirmation' ? 'Confirming on Solana…' : 'Preparing order…') : tradeLabel}<Icon name="arrow"/></button>
    </form>}
    {state.expired && !state.resolved && <div className="trade-end"><h2>Trading closed</h2><p>Waiting for the market creator to publish the outcome.</p>{isCreator && <><div className="trade-sides">{['yes', 'no'].map((value) => <button key={value} disabled={pending} className={value} aria-pressed={confirmSide === value} onClick={() => { setConfirmSide(value); void refreshProposal().catch((err) => setError(err.message)); }}>Resolve {value.toUpperCase()}</button>)}</div>{confirmSide && <form className="settlement-form" onSubmit={(event) => { event.preventDefault(); void transact('resolve'); }}>
      {approvedProposal ? <div className="review-summary"><p>{approvedProposal.approval ? 'The approved source and explanation will be used.' : 'Waiting for the assigned editor.'}</p><p>{approvedProposal.explanation}</p><a className="text-link" href={approvedProposal.url} target="_blank" rel="noreferrer">View proposed evidence</a></div> : <>
      <label htmlFor="settlement-source">Evidence URL</label><input id="settlement-source" type="url" placeholder="https://" required disabled={pending} value={evidence.url} onChange={(event) => setEvidence({ ...evidence, url: event.target.value })}/>
      <label htmlFor="settlement-explanation">Why did {confirmSide.toUpperCase()} win?</label><textarea id="settlement-explanation" rows="3" required disabled={pending} value={evidence.explanation} onChange={(event) => setEvidence({ ...evidence, explanation: event.target.value })}/></>}
      <p className="field-help">The source and explanation will be published with the result on Solana.</p>
      <button className="button primary full" disabled={pending}>{pending ? 'Resolving…' : `Confirm ${confirmSide.toUpperCase()} outcome`}</button>
    </form>}</>}</div>}
    {state.winner && <div className="trade-end"><h2>{state.winner.toUpperCase()} won.</h2><p>Each winning share redeems for 1 test USDC.</p>{wallet && winningAmount > 0 && <button className="button primary full" disabled={pending} onClick={() => transact('claim')}>{pending ? 'Claiming…' : `Claim ${chain.human(winningAmount)} test USDC`}</button>}{wallet && position && !winningAmount && <p className="field-help">This wallet has no unclaimed winning shares.</p>}{isCreator && <button className="button secondary full" disabled={pending} onClick={() => transact('residuals')}>Claim pool residuals</button>}</div>}
    {state.resolved && !state.winner && <div className="trade-end"><h2>Market settled</h2><p>The market closed without a binary winner.</p></div>}
    <Notice notice={error ? { text: error, type: 'error' } : null}/>
    {position && <p className="position-line">Your position <b>{chain.human(position.yes)} YES</b><b>{chain.human(position.no)} NO</b></p>}
    <button className="wallet-link text-link" onClick={openWalletDialog}><Icon name="wallet" size={15}/> Test wallet</button>
    {compact && <a className="text-link embed-footer" href={absoluteMarket(verifiedRef)} target="_blank" rel="noreferrer">Open on OddsTile <Icon name="up" size={15}/></a>}
  </div>;
}

function MarketActivity({ address }) {
  const [trades, setTrades] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setBusy(true);
    setError('');
    try { setTrades(await chain.recentTrades(address)); }
    catch (error) { setError(chain.describeError(error)); }
    finally { setBusy(false); }
  }
  const directionName = { usdcToYes: 'Buy YES', usdcToNo: 'Buy NO', yesToUsdc: 'Sell YES', noToUsdc: 'Sell NO', yesToNo: 'YES to NO', noToYes: 'NO to YES' };
  return <article className="surface market-info activity-card"><h2>Market activity</h2><p>Swaps found in the 12 most recent transactions for this market.</p><button className="button secondary activity-button" onClick={load} disabled={busy}>{busy ? 'Reading transactions…' : trades ? 'Refresh activity' : 'Load activity'}</button>
    <Notice notice={error ? { text: error, type: 'error' } : null}/>
    {trades && (trades.length ? <><p className="field-help"><strong>{trades.length}</strong> {trades.length === 1 ? 'trade' : 'trades'} · <strong>{new Set(trades.map((item) => item.wallet)).size}</strong> {new Set(trades.map((item) => item.wallet)).size === 1 ? 'wallet' : 'wallets'}</p><ul>{trades.map((item, index) => <li key={`${item.signature}-${index}`}><span>{directionName[item.direction] || 'Swap'} <small>{chain.human(item.input)} {item.direction.startsWith('usdc') ? 'test USDC' : 'shares'} · {chain.trimAddress(item.wallet)}</small></span><a className="text-link" target="_blank" rel="noreferrer" href={chain.explorer(item.signature)}>Receipt <Icon name="up" size={15}/></a></li>)}</ul></> : <p className="field-help">No swaps in this window.</p>)}
  </article>;
}

function SettlementEvidence({ resolution }) {
  return <article className="surface market-info settlement-evidence">
    <h2>Settlement evidence</h2>
    {resolution.evidence ? <>
      <p>{resolution.evidence.explanation}</p>
      <a className="text-link" href={resolution.evidence.url} target="_blank" rel="noreferrer">Open source <Icon name="up" size={15}/></a>
    </> : <p>The creator published this outcome without an evidence link.</p>}
    <a className="text-link" href={chain.explorer(resolution.signature)} target="_blank" rel="noreferrer">Signed settlement receipt <Icon name="up" size={15}/></a>
  </article>;
}

function MarketSettlement({ address }) {
  const [resolution, setResolution] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const result = await chain.resolutionEvidence(address);
      if (result) setResolution(result);
      else setError('The resolution receipt is unavailable from this RPC.');
    } catch (err) { setError(chain.describeError(err)); }
  }, [address]);
  useEffect(() => { void load(); }, [load]);
  if (resolution) return <SettlementEvidence resolution={resolution}/>;
  return <section className="surface market-info"><h2>Settlement evidence</h2>{error ?
    <><p>{error}</p><button className="button secondary" onClick={load}>Retry settlement receipt</button></> :
    <p role="status">Reading the confirmed outcome…</p>}</section>;
}

function MarketPage({ refData, initialSide, account, alerts, ...props }) {
  const info = useMarket(refData);
  const { market, rules, error, rulesError, rulesPending, refresh, loadRules } = info;
  const [copy, setCopy] = useState('');
  const hasMarket = Boolean(market);
  useEffect(() => { if (hasMarket) recordVisit(refData.address, 'view'); }, [hasMarket, refData.address]);
  useEffect(() => { if (market && account && !rulesPending && !rulesError) chain.trackMarket({ ...refData, signature: rules?.signature }, account); }, [market, rules, account, rulesPending, rulesError]);
  useEffect(() => { if (!copy) return; const timeout = setTimeout(() => setCopy(''), 2200); return () => clearTimeout(timeout); }, [copy]);
  if (!market) return <section className={compact ? 'embed-shell' : 'wrap page'}><div className="empty"><Icon name="tiles" size={32}/><h1>{error ? 'Market unavailable' : 'Opening market…'}</h1><p>{error || 'Reading the market from Solana devnet.'}</p>{error && <button className="button primary" onClick={async () => loadRules(await refresh())}>Retry</button>}</div></section>;
  const state = chain.marketState(market);
  const verifiedRef = { ...refData, signature: rules?.signature };
  const canSignHere = account && canSignWithSession(account.id);
  const trade = <Trade key={account?.id || 'guest'} refData={refData} info={info} initialSide={initialSide} account={account} {...props}/>;
  if (compact) return <main className="embed-shell">{account && canSignHere ? trade : <PublicEmbed market={market} state={state} rules={rules} refData={verifiedRef}/>}</main>;
  async function copyShare(kind) {
    try {
      if (kind === 'card') await newsletterCard(market);
      else await copyText(kind === 'embed' ? clipCode(verifiedRef) : absoluteMarket(verifiedRef));
      setCopy(kind);
    }
    catch (error) { props.notify(chain.describeError(error), 'error'); }
  }
  return <section className="wrap page market-page"><a className="back-link" href="#/markets">All markets</a><div className="market-layout">
    <div className="market-heading"><div className="overline"><span className="inline-tile"/>{rules?.category || 'Prediction market'}</div><h1>{chain.readName(market)}</h1><p><Icon name="clock" size={18}/>{state.winner ? `Resolved ${state.winner.toUpperCase()}` : state.resolved ? 'Market settled' : `${state.expired ? 'Closed' : 'Closes'} ${new Date(state.end * 1000).toLocaleString()}`}</p></div>
    <aside aria-label="Trade and settlement">{trade}</aside>
    <div className="market-details">
    <article className="surface market-info"><h2>Resolution rules</h2><p>{rulesError || (rulesPending ? 'Checking the creation transaction…' : rules?.rules || 'This market has no verified OddsTile rules attached.')}</p>{rulesError && <button className="button secondary" onClick={() => loadRules(market)}>Retry rules</button>}<dl><div><dt>Resolution authority</dt><dd><a className="text-link" href={chain.explorer(market.authority.toBase58(), 'address')} target="_blank" rel="noreferrer">{chain.trimAddress(market.authority.toBase58())} <Icon name="up" size={14}/></a></dd></div><div><dt>Market on Solana</dt><dd><a className="text-link" href={chain.explorer(refData.address, 'address')} target="_blank" rel="noreferrer">{chain.trimAddress(refData.address)} <Icon name="up" size={14}/></a></dd></div>{rules?.signature && <div><dt>On-chain rules</dt><dd><a className="text-link" href={chain.explorer(rules.signature)} target="_blank" rel="noreferrer">Creation receipt <Icon name="up" size={14}/></a></dd></div>}</dl></article>
    <article className="surface market-info share"><h2>Share this tile</h2><p>Send the direct link or add an interactive card to a site that supports iframes.</p><div className="share-actions"><button className="button secondary" onClick={() => copyShare('link')}><Icon name={copy === 'link' ? 'check' : 'link'}/>{copy === 'link' ? 'Copied link' : 'Copy link'}</button><button className="button secondary" onClick={() => copyShare('embed')}><Icon name={copy === 'embed' ? 'check' : 'code'}/>{copy === 'embed' ? 'Copied code' : 'Copy embed code'}</button><button className="button secondary" onClick={() => copyShare('card')}><Icon name="card"/>{copy === 'card' ? 'Card downloaded' : 'Download newsletter card'}</button><FollowButton address={refData.address} alerts={alerts} notify={props.notify}/><a className="button secondary" href={marketLink(verifiedRef).replace('#/market/', '#/embed-preview/')}>Test the embed <Icon name="up" size={15}/></a></div><div className="sr-only" role="status">{copy ? 'Copied to clipboard' : ''}</div></article>
    {account?.id === market.authority.toBase58() && <PublisherAnalytics market={market} refData={verifiedRef} urlFor={absoluteMarket} embedFor={clipCode} copyText={copyText}/>}
    {account && <EditorReview account={account} market={market} refData={verifiedRef} marketLink={marketLink}/>}
    {state.winner && <MarketSettlement address={refData.address}/>}
    <MarketActivity address={refData.address}/>
    {rules?.signature && <article className="surface market-info"><h2>Market proof</h2><p>Share verified creation details, trading wallets, swaps, volume, and fees.</p><a className="button secondary activity-button" href={proofLink(verifiedRef)}>View public proof <Icon name="up" size={15}/></a></article>}
    </div></div></section>;
}

function ProofPage({ refData }) {
  const { market, rules, error, rulesError, rulesPending, refresh, loadRules } = useMarket(refData);
  const [report, setReport] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function load(before) {
    if (!rules?.signature || busy) return;
    setBusy(true);
    setProblem('');
    try {
      const page = await chain.marketProofPage(refData, rules.signature, before);
      setReport((previous) => chain.combineProof(before ? previous : null, page));
    }
    catch (error) { setProblem(chain.describeError(error)); }
    finally { setBusy(false); }
  }

  useEffect(() => { if (rules?.signature) void load(); }, [rules?.signature]);
  async function share() {
    try {
      await copyText(new URL(proofLink({ ...refData, signature: rules.signature }), location.href).href);
      setMessage('Proof link copied.');
    } catch (error) { setMessage(chain.describeError(error)); }
  }

  const resolution = report?.lifecycle.find((entry) => entry.label === 'Market resolution');
  return <section className="wrap page proof-page">
    <PageHeading tag="Solana devnet evidence" title="Market proof">{market ? chain.readName(market) : 'Reading the market and creation receipt.'}</PageHeading>
    {!rules && <div className="surface"><h2>{error || rulesError ? 'Evidence unavailable' : rulesPending ? 'Verifying creation…' : 'No verified OddsTile creation'}</h2><p>{error || rulesError || (rulesPending ? 'Checking the market creator’s signed transaction.' : 'A valid OddsTile creation receipt is required before this market’s activity can be reported.')}</p>{(error || rulesError) && <button className="button secondary activity-button" onClick={async () => loadRules(await refresh())}>Retry verification</button>}</div>}
    {rules && <><div className="surface proof-details">
      <div><Status>Verified creation</Status><p>{rules.rules}</p></div>
      <div className="share-actions"><a className="button secondary" href={chain.explorer(rules.signature)} target="_blank" rel="noreferrer">Creation receipt <Icon name="up" size={15}/></a><button className="button secondary" onClick={share}><Icon name="link" size={16}/> Copy proof link</button><a className="button secondary" href={marketLink({ ...refData, signature: rules.signature })}>Open market</a></div>
      {message && <p className="field-help" role="status">{message}</p>}
    </div>
    {resolution && <SettlementEvidence resolution={resolution}/>}
    <div className="section-heading proof-heading"><h2>Confirmed market activity</h2><button className="button secondary" onClick={() => load()} disabled={busy}>{busy ? 'Reading receipts…' : report ? 'Refresh evidence' : 'Load evidence'}</button></div>
    <Notice notice={problem ? { type: 'error', text: problem } : null}/>
    {report && <><dl className="proof-stats">
      <div className="surface"><dt>Unique trading wallets</dt><dd>{report.wallets}</dd></div>
      <div className="surface"><dt>Swaps</dt><dd>{report.trades.length}</dd></div>
      <div className="surface"><dt>Volume · test USDC</dt><dd>{chain.human(report.volume)}</dd></div>
      <div className="surface"><dt>pm-AMM fees paid · test USDC</dt><dd>{chain.human(report.fees)}</dd></div>
    </dl>
    <dl className="proof-wallet-counts"><div><dt>One trade transaction</dt><dd>{report.singleTradeWallets}</dd></div><div><dt>Returning wallets</dt><dd>{report.returningWallets}</dd></div></dl>
    <p className="field-help">{report.historyComplete ? 'Coverage goes back to market creation.' : report.before ? 'Totals reflect the receipts loaded so far.' : 'The RPC history ended before the creation receipt.'} Volume is gross test USDC per swap. Fees count transfers to the DAO and creator. Direct outcome swaps move shares and contribute no USDC volume. Wallet counts are addresses. {report.unavailable ? `${report.unavailable} transaction records could not be read. ` : ''}{report.partialTrades ? `${report.partialTrades} swaps lack decoded collateral totals. ` : ''}Solana devnet uses test funds.</p>
    {report.before && <button className="button secondary activity-button" disabled={busy} onClick={() => load(report.before)}>Load older receipts</button>}
    {report.trades.length > 0 && <article className="surface activity-card proof-trades"><h2>Swap receipts</h2><ul>{report.trades.map((entry, index) => <li key={`${entry.signature}-${index}`}><span>{chain.trimAddress(entry.wallet)}<small>{entry.settlement ? `${chain.human(entry.settlement.volume)} volume · ${chain.human(entry.settlement.fee)} fees` : 'Collateral totals unavailable'}</small></span><a className="text-link" target="_blank" rel="noreferrer" href={chain.explorer(entry.signature)}>Receipt <Icon name="up" size={15}/></a></li>)}</ul></article>}
    {report.lifecycle.length > 0 && <article className="surface activity-card proof-trades"><h2>Settlement receipts</h2><ul>{report.lifecycle.map((entry) => <li key={`${entry.signature}-${entry.label}`}><span>{entry.label}</span><a className="text-link" target="_blank" rel="noreferrer" href={chain.explorer(entry.signature)}>Receipt <Icon name="up" size={15}/></a></li>)}</ul></article>}
    </>}
    </>}
  </section>;
}

function PublicEmbed({ market, state, rules, refData }) {
  const [side, setSide] = useState('yes');
  const open = !state.resolved && !state.expired;
  const estimate = open && chain.quote(market, side, 'buy', 5_000_000);
  const price = Math.round(state.price * 100);
  return <article className="surface trading-card">
    <div className="tile-top"><span><Icon name="tiles" size={17}/> ODDS TILE</span><Status>{state.resolved ? 'Resolved' : state.expired ? 'Closed' : 'Devnet'}</Status></div>
    <h1>{chain.readName(market)}</h1>
    {!state.resolved && <><div className="odds-labels"><span>YES {price}¢</span><span>NO {100 - price}¢</span></div><div className="preview-bar" aria-hidden="true"><i style={{ transform: `scaleX(${price / 100})` }}/></div></>}
    {state.winner && <p>{state.winner.toUpperCase()} won.</p>}
    {state.resolved && !state.winner && <p>The market closed without a binary winner.</p>}
    {rules && <details className="inline-rules public-rules"><summary>Resolution rules</summary><p>{rules.rules}</p></details>}
    {open && <>
      <div className="trade-sides" role="group" aria-label="Quote an outcome">{['yes', 'no'].map((value) => <button key={value} className={value} aria-pressed={side === value} onClick={() => setSide(value)}>{value.toUpperCase()}</button>)}</div>
      <div className="quote-line"><span>5 test USDC buys about</span><strong aria-live="polite">{estimate ? `${chain.human(estimate.out)} ${side.toUpperCase()} shares` : 'Quote unavailable'}</strong></div>
    </>}
    <a className="button primary full" href={absoluteMarket(refData, false, open ? side : undefined, publisherSource, publisherVisit())} onClick={() => { if (open) recordVisit(refData.address, 'click'); }} target="_blank" rel="noreferrer">{open ? `Review ${side.toUpperCase()} trade` : 'Open market'} <Icon name="up" size={15}/></a>
  </article>;
}

function EmbedSample({ refData }) {
  return <section className="wrap page"><a className="back-link" href={absoluteMarket(refData)}>Back to market</a><PageHeading tag="Embed preview" title="A tile in the wild.">This page hosts the same iframe your readers will see. The tile reads and trades against the original Solana market.</PageHeading><div className="embed-demo"><div className="embed-demo-top"><Icon name="browser"/> Sample publisher page</div><iframe src={absoluteMarket(refData, true)} title="OddsTile prediction market" width="100%" height="690"/></div></section>;
}

function PublisherPilot() {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  async function copyStarter() {
    try {
      await copyText('Question: Will [measurable event] occur before [date and time]?\nSource: [where the result can be checked]\nYES if: [specific condition]\nOtherwise: NO');
      setCopied(true); setError('');
    } catch (err) { setError(chain.describeError(err)); }
  }
  return <section className="wrap page pilot-page">
    <PageHeading tag="Publisher pilot" title="Put a market in your next story.">Use one question your readers already debate. This pilot runs on Solana devnet with test funds.</PageHeading>
    <div className="pilot-layout">
      <article className="surface form-card">
        <h2>Start with a question</h2>
        <ol><li>Write a binary question, deadline, and evidence source.</li><li>Publish it in Creator Studio and paste the iframe into an HTML block in your article.</li><li>Share the article with readers, then resolve the market with the source you used.</li></ol>
        <div className="share-actions"><a className="button primary" href="#/studio">Create a pilot market <Icon name="arrow"/></a><button className="button secondary" onClick={copyStarter}>{copied ? 'Template copied' : 'Copy question template'}</button></div>
        <Notice notice={error ? { text: error, type: 'error' } : null}/>
        <p>Share your market’s public proof to show trades, addresses, collateral volume, fees, and the signed result. Label team verification when reporting independent participation.</p>
      </article>
      <aside><iframe title="Example market for publishers" src={absoluteMarket(showcase, true)} width="100%" height="480"/><a className="text-link" href={proofLink(showcase)}>Read the team demo receipts <Icon name="up" size={15}/></a></aside>
    </div>
  </section>;
}

function Guide() {
  return <section className="wrap page guide"><PageHeading tag="Quick guide" title="How OddsTile works.">From a YES or NO question to a market your readers can use inside your site.</PageHeading><div className="guide-list">
    <details open><summary>What makes a good market?<Icon name="down"/></summary><p>Write a question with two mutually exclusive outcomes. Specify the cutoff, an evidence source, and what counts as YES. Your creation transaction records these rules on Solana.</p></details>
    <details><summary>How do I publish and embed it?<Icon name="down"/></summary><p>Open Creator Studio, request test funds, and publish your question with starting liquidity. On the market page, copy the embed code and paste it into an HTML block on your site. If your publisher disallows iframes, use the direct link.</p></details>
    <details><summary>Where do I get test funds?<Icon name="down"/></summary><p>Open Creator Studio and choose Request test USDC for market collateral. For fees and account rent, copy your connected wallet address from the wallet menu and paste it into the Solana devnet faucet.</p><a className="text-link" href="https://faucet.solana.com/" target="_blank" rel="noreferrer">Open SOL faucet <Icon name="up" size={15}/></a></details>
    <details><summary>How do readers trade and claim?<Icon name="down"/></summary><p>Sign in to OddsTile and open the market. Pick YES or NO, review the quote, and approve the transaction in your Solana wallet. After resolution, connect the same wallet to redeem winning shares for test USDC.</p></details>
    <details><summary>Who chooses the outcome?<Icon name="down"/></summary><p>The publishing wallet is the resolution authority. After trading closes, that wallet selects an outcome using the rules attached at creation. Trades and payouts use the Predict pm-AMM program on Solana devnet.</p><a className="text-link" href="https://predict-pm-amm.dev/" target="_blank" rel="noreferrer">Predict documentation <Icon name="up" size={15}/></a></details>
    </div><a className="button primary" href="#/studio">Create a market <Icon name="arrow"/></a></section>;
}

function Login({ onSuccess, reason }) {
  const [wallets, setWallets] = useState(availableWallets);
  const handoff = new URL(location.pathname, location.origin);
  handoff.hash = location.hash;
  if (publisherSource) {
    handoff.searchParams.set('source', publisherSource);
    handoff.searchParams.set('visit', publisherVisit());
  }
  const walletLinks = location.protocol === 'https:' && !wallets.length;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    const update = () => setWallets(availableWallets());
    const timer = setTimeout(update, 600);
    window.addEventListener('focus', update);
    return () => { clearTimeout(timer); window.removeEventListener('focus', update); };
  }, []);
  async function connect(name) {
    setBusy(name); setError('');
    try { onSuccess(await signIn(name)); }
    catch (error) { setError(error.code === 4001 ? 'Signature declined. Choose a wallet to try again.' : error.message); }
    finally { setBusy(''); }
  }
  return <section className="wrap account-page">
    <div className="account-art"><img src="/mascot.webp" alt="Pip the frog sitting on prediction tiles" width="910" height="910"/></div>
    <div className="surface account-form">
      <span className="overline"><span className="inline-tile"/> Solana devnet</span>
      <h1>Sign in with your wallet.</h1>
      <p>{reason || 'Your wallet holds your shares and identifies the markets you publish.'} Select Solana devnet in your wallet and approve the free sign-in message.</p>
      {wallets.map((name) => <button key={name} className="button primary full wallet-choice" disabled={!!busy} onClick={() => connect(name)}><Icon name="wallet"/>{busy === name ? 'Waiting for signature…' : `Connect ${name}`}</button>)}
      {!wallets.length && <div className="wallet-discovery">
      {walletLinks && <div className="wallet-handoff"><a className="button primary full" href={`https://phantom.com/ul/browse/${encodeURIComponent(handoff.href)}?ref=${encodeURIComponent(location.origin)}`}>Open in Phantom</a><a className="button secondary full" href={`https://solflare.com/ul/v1/browse/${encodeURIComponent(handoff.href)}?ref=${encodeURIComponent(location.origin)}`}>Open in Solflare</a></div>}<strong>No wallet detected</strong><p>Enable an extension, or open this page inside the Phantom or Solflare mobile app.</p><a className="text-link" href="https://phantom.com/download" target="_blank" rel="noreferrer">Get Phantom <Icon name="up" size={15}/></a> <a className="text-link" href="https://www.solflare.com/download/" target="_blank" rel="noreferrer">Get Solflare <Icon name="up" size={15}/></a><button className="button secondary full" onClick={() => setWallets(availableWallets())}>Check for wallets</button></div>}
      <Notice notice={error ? { text: error, type: 'error' } : null}/>
    </div></section>;
}

function App() {
  const [view, setView] = useState(route);
  const [account, setAccount] = useState(null);
  const [authStatus, setAuthStatus] = useState('checking');
  const [authError, setAuthError] = useState('');
  const [wallet, setWallet] = useState(null);
  const alerts = useFollowAlerts(compact ? null : wallet, compact ? null : account);
  const [funds, setFunds] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const dialogRef = React.useRef(null);
  const faucetLock = React.useRef(false);
  const currentAccount = React.useRef(null);
  const sessionRequest = React.useRef(0);

  const acceptAccount = useCallback((user) => {
    chain.setWalletAccount(user);
    if (currentAccount.current?.id !== user?.id) {
      setWallet(null);
      setFunds(null);
      setNotice(null);
      dialogRef.current?.close();
    }
    currentAccount.current = user;
    setAccount((previous) => previous?.id === user?.id ? previous : user);
    setAuthError('');
    setAuthStatus('ready');
  }, []);

  const syncSession = useCallback(async () => {
    const attempt = ++sessionRequest.current;
    try {
      const user = await readSession();
      if (attempt === sessionRequest.current) acceptAccount(user);
    } catch (error) {
      if (attempt !== sessionRequest.current) return;
      acceptAccount(null);
      setAuthStatus('unavailable');
      setAuthError(error.message);
    }
  }, [acceptAccount]);

  useEffect(() => {
    void syncSession();
    const onStorage = (event) => { if (event.key === 'oddstile.session.changed') void syncSession(); };
    const onVisible = () => { if (!document.hidden) void syncSession(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('oddstile-session-ended', syncSession);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(onVisible, 60_000);
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener('oddstile-session-ended', syncSession); document.removeEventListener('visibilitychange', onVisible); clearInterval(timer); };
  }, [syncSession]);

  useEffect(() => {
    if (!account) return;
    setWallet(sessionWallet(account));
    void flushAttributions(account.id);
    return observeWallet(account.id, async () => {
      if (currentAccount.current?.id !== account.id) return;
      sessionRequest.current++;
      acceptAccount(null);
      try { await endSession(); announceSession(); }
      catch { setAuthError('Reconnect your wallet to continue.'); }
    });
  }, [account]);

  useEffect(() => {
    const onRoute = () => { setView(route()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onRoute);
    return () => window.removeEventListener('hashchange', onRoute);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), notice.type === 'error' ? 10000 : 6500);
    return () => clearTimeout(timeout);
  }, [notice]);

  function notify(text, type = 'success', signature) { setNotice({ text, type, signature }); }
  async function ensureWallet() {
    const user = currentAccount.current;
    if (!user) throw new Error('Sign in to use a test wallet.');
    const next = wallet || sessionWallet(user);
    if (currentAccount.current?.id !== user.id) throw new Error('Your session changed. Sign in again to continue.');
    setWallet(next);
    return next;
  }
  function announceSession() {
    try { localStorage.setItem('oddstile.session.changed', String(Date.now())); } catch { /* Session refresh also runs when the tab becomes visible. */ }
  }
  function signedIn(user) {
    sessionRequest.current++;
    acceptAccount(user);
    announceSession();
    if (view.page === 'login') location.hash = '#/studio';
  }
  async function signOut() {
    try {
      await endSession();
      sessionRequest.current++;
      acceptAccount(null);
      announceSession();
    } catch (error) { notify(error.message, 'error'); }
  }
  const refreshWallet = useCallback(async (signer) => {
    const user = currentAccount.current;
    if (!user || signer?.publicKey.toBase58() !== user.id) return null;
    try { const data = await chain.balances(signer); if (currentAccount.current?.id === user?.id) setFunds(data); return data; }
    catch (error) { if (currentAccount.current?.id === user?.id) setNotice({ text: chain.describeError(error), type: 'error' }); return null; }
  }, []);
  useEffect(() => { void refreshWallet(wallet); }, [wallet, refreshWallet]);

  async function fund(creator, signer) {
    if (faucetLock.current) throw new Error('A faucet request is already running.');
    faucetLock.current = true;
    setBusy(true);
    const user = currentAccount.current;
    try {
      const chosen = signer || await ensureWallet();
      const signature = await chain.faucet(chosen, creator);
      chain.saveReceipt('Received test funds', signature, undefined, user);
      const details = await refreshWallet(chosen);
      if (currentAccount.current?.id === user?.id) {
        const message = details?.sol === 0 ? 'Test USDC received. Request devnet SOL separately for fees.' : 'Test USDC received.';
        notify(message, 'success', signature);
      }
      return details;
    } catch (error) { notify(chain.describeError(error), 'error'); throw error; }
    finally { setBusy(false); faucetLock.current = false; }
  }

  function openWalletDialog() { setNotice(null); dialogRef.current.showModal(); void refreshWallet(wallet); }

  const walletProps = { account, wallet, funds, busy, ensureWallet, fund, notify, refreshWallet, openWalletDialog };
  const refData = { address: view.address, signature: view.signature };
  const initialSide = view.side;
  const sampleFrame = view.page === 'embed-preview' && view.address;
  const pages = {
    home: <Home/>, markets: <Markets/>, studio: <Studio {...walletProps}/>, guide: <Guide/>, pilot: <PublisherPilot/>,
    portfolio: <ReaderPortfolio key={account?.id} wallet={wallet} marketLink={marketLink} notify={notify}/>,
    alerts: <ReaderAlerts alerts={alerts} marketLink={marketLink}/>,
    market: view.address ? <MarketPage key={`${view.address}:${view.signature}:${view.side}`} refData={refData} initialSide={initialSide} alerts={alerts} {...walletProps}/> : <Markets/>,
    proof: view.address ? <ProofPage key={`${view.address}:${view.signature}`} refData={refData}/> : <section className="wrap page"><PageHeading tag="Market proof" title="Open a proof link.">A creator can share it from a market page after publishing.</PageHeading></section>,
  };
  const privateView = ['markets', 'market', 'studio', 'embed-preview', 'portfolio', 'alerts'].includes(view.page);
  let content = sampleFrame ? <EmbedSample refData={refData}/> : pages[view.page] || <section className="wrap page"><PageHeading tag="OddsTile" title="Page unavailable.">Visit the market directory to find a tile.</PageHeading><a className="button primary" href="#/markets">Explore markets</a></section>;
  if (compact) content = view.page === 'market' && view.address ? pages.market : <main className="embed-shell"><div className="empty"><h1>Open a market tile</h1><p>This embed needs a shared market link.</p><a className="button secondary" href={location.pathname} target="_blank" rel="noreferrer">Open OddsTile</a></div></main>;
  else if (view.page === 'login' || (privateView && !account)) {
    if (authStatus === 'checking') content = <section className="wrap page"><div className="empty" role="status"><h1>Checking your session…</h1></div></section>;
    else if (authStatus === 'unavailable') content = <section className="wrap page"><div className="empty"><h1>Sign-in unavailable</h1><p>{authError}</p><button className="button primary" onClick={syncSession}>Retry</button></div></section>;
    else if (account) content = <section className="wrap page"><PageHeading tag="Your account" title="You’re signed in.">{account.id}</PageHeading><a className="button primary" href="#/studio">Open Creator Studio</a></section>;
    else content = <Login onSuccess={signedIn} reason={privateView ? 'Sign in to continue to the page you opened.' : undefined}/>;
  }
  return <>
    {!compact && <><a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a><Header current={sampleFrame ? 'market' : view.page} account={account} wallet={wallet} onWallet={openWalletDialog} unread={alerts.unread}/></>}
    {compact ? content : <main id="main-content" tabIndex={-1}>{content}</main>}
    {!compact && <Footer/>}
    <WalletDialog {...walletProps} notice={notice} syncBalance={refreshWallet} dialogRef={dialogRef} signOut={signOut} fund={(creator) => fund(creator).catch(() => {})}/>
    <div className="toast-area" aria-live="polite"><Notice notice={notice}/></div>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
