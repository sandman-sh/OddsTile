const paths = {
  up: <path d="M7 17 17 7M7 7h10v10" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  copy: <><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16" />,
  wallet: <><path d="M20 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M4 7h15a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-4a3 3 0 0 1 0-6h6"/><path d="M15.5 13h.01"/></>,
  check: <path d="m5 12 4 4L19 6" />,
  tiles: <><path d="m12 3 9 6-9 6-9-6Z"/><path d="m3 14 9 6 9-6"/></>,
  chart: <><path d="M4 4v16h16M7 15l4-4 3 2 5-6"/><path d="M16 7h3v3"/></>,
  bell: <><path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4zM10 19a2 2 0 0 0 4 0"/></>,
  card: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m6 16 4-4 3 2 3-4 2 6M8 8h.01"/></>,
  clock: <><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></>,
  menu: <path d="M5 8h14M5 16h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  link: <><path d="M10 8 13 5a4 4 0 0 1 6 6l-3 3M14 16l-3 3a4 4 0 0 1-6-6l3-3M8 16l8-8"/></>,
  browser: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01m3 0h.01"/></>,
  spark: <path d="M12 3c0 5 4 9 9 9-5 0-9 4-9 9 0-5-4-9-9-9 5 0 9-4 9-9Z" />,
};

export function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function Brand() {
  return <><img className="brand-mark" src="/favicon.svg" width="32" height="32" alt=""/><span>OddsTile<span className="wordmark-period">.</span></span></>;
}
