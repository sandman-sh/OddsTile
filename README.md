<p align="center">
  <img src="public/oddstile-banner.png" alt="OddsTile. Prediction markets for publishers. Built on Solana devnet." width="1200" />
</p>

# OddsTile

OddsTile helps publishers turn a question in an article, newsletter, or community page into an embeddable YES or NO prediction market. Readers can see the odds, preview a trade, and sign transactions with their Solana wallet. Publishers can attach evidence to the result and share a public record of what happened.

The application uses the [Predict pm-AMM](https://predict-pm-amm.dev/) on **Solana devnet**. Market positions and payouts use test USDC. Devnet SOL pays network fees and account rent.

## Product

| For publishers | For readers |
| --- | --- |
| Create a market from a template, set the cutoff and rules, and fund the opening pool. | View live odds and preview a trade in a public embed. |
| Share a direct link, embed an iframe, or download a dated newsletter card. | Buy, sell, or switch between YES and NO shares in one wallet-approved transaction. |
| Use a separate link for each article to measure visits, trade clicks, and confirmed swaps. | View holdings across devices, follow outcomes, and redeem winning shares from Portfolio. |
| Assign an editor to review the proposed result, then sign the settlement and evidence. | Inspect the creation, trades, settlement, and payout through the market’s public proof page. |

## Quick start

Install Node.js 22.13 or newer and clone the repository. [Node.js downloads](https://nodejs.org/)

```sh
git clone https://github.com/sandman-sh/OddsTile.git
cd OddsTile
npm ci
npm run dev
```

Open the URL printed by Vite. The following commands build the app and serve it through the Node.js API.

```sh
npm run build
npm start
```

The production server listens on [127.0.0.1:4175](http://127.0.0.1:4175/) by default.

## Publish and settle a market

1. Connect Phantom or Solflare and approve the sign-in message. Select Solana devnet in your wallet.
2. In **Creator Studio**, select **Request test USDC**. Copy your wallet address from the wallet menu to obtain devnet SOL from the [Solana faucet](https://faucet.solana.com/).
3. Set the question, trading window, resolution rules, and starting liquidity. Publish the market and approve the creation transaction.
4. Copy the market link or iframe. For email, download the newsletter card and link it to the live market. Readers can view public embeds. Wallet approval opens in OddsTile when the wallet cannot sign inside the frame.
5. After trading closes, publish the outcome with an HTTPS evidence source and a short explanation. If you requested editor review, the assigned wallet must approve the proposal before OddsTile enables settlement.
6. Open **View public proof** to inspect creation, swap, settlement, and redemption receipts. The proof reports gross collateral volume and fees actually transferred.

Article attribution requires the source ID to appear in the signed swap transaction. Editor approval is an OddsTile workflow, and the market authority signs final settlement on Solana. Alerts appear in the app. Supported desktop browsers can also display notifications while OddsTile is running.

## Architecture

| Layer | Responsibility |
| --- | --- |
| **React and Vite** | Public tiles, wallet connection, creator tools, trade previews, portfolio, and proof. |
| **Node.js and SQLite** | Wallet sign-in and session revocation, source analytics, follows, and editor approvals. |
| **Solana JSON-RPC gateway** | Cluster verification, market reads, and submission of wallet-signed transactions. |
| **Predict pm-AMM** | Binary market accounts, liquidity, swaps, resolution, and winning-share redemption. |

The server verifies a short-lived Ed25519 sign-in message bound to the wallet and site, then issues an HTTP-only session cookie. Wallets sign transactions locally. Rules, article attribution, and settlement evidence are carried in transaction memos. OddsTile reads current prices and positions from devnet.

## Configuration

Copy [`.env.example`](.env.example) to `.env` when you need to override the defaults.

| Variable | Purpose | Default |
| --- | --- | --- |
| `HOST` | Bind address for the production server. | `127.0.0.1` |
| `PORT` | Production server port. | `4175` |
| `ODDSTILE_ORIGIN` | Public HTTPS origin for wallet sign-in and API checks behind a proxy. | Request origin for direct local hosting |
| `ODDSTILE_AUTH_DB` | SQLite path for sessions and app data. | `.data/accounts.sqlite` |
| `ODDSTILE_DEVNET_RPC` | Server-side Solana devnet HTTPS endpoint. | Public Solana devnet RPC |
| `ODDSTILE_RPC_PROVIDER` | Display label for a configured provider. Recognizes `helius` and `orbitflare`. | Derived from the configuration |

For a hosted instance, use a public HTTPS origin and persistent storage for the SQLite file. The [Dockerfile](Dockerfile) builds the same app and uses `/app/.data` for persistent storage. Confirm the selected RPC at `/api/solana/status`.

On **Vercel**, connect a Turso database to the project for the Production environment, then deploy. The integration sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for the API function. Use a separate database if enabling wallet sign-in on preview deployments. With a fresh browser, `/api/auth/session` should return `401` with a JSON response. Then sign a wallet message and confirm the account stays signed in after reloading. [Turso on Vercel](https://vercel.com/marketplace/tursocloud/database)

## Verification

```sh
npm test
npm run build
npm run verify:devnet
```

The automated tests cover wallet sign-in, session revocation, source attribution, editor proposals, signed minimums, and swap accounting. The devnet verifier uses two local test wallets to publish a market, buy and sell shares, resolve the result, and verify the redemption. It prints funding instructions if the wallets need devnet SOL. Local test wallets are stored in the ignored `.verify/` directory.

## Credits

- [Predict pm-AMM](https://predict-pm-amm.dev/) and its TypeScript SDK
- [Solana](https://solana.com/) and the [Solana Explorer](https://explorer.solana.com/?cluster=devnet)
- [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans), distributed with its [SIL Open Font License](public/fonts/instrument-sans-OFL.txt)
- [Third-party notices](THIRD_PARTY_NOTICES.txt)
