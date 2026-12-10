# 🔭 Longtail Scout

An AI research agent for long-tail Solana tokens — built for the **Superteam Earn × CoinGecko** hackathon track **“AI Agents with CoinGecko Data”** (1–15 Dec 2026).

Paste a ticker or a Solana mint address and get a **due-diligence memo where every number is cited to its CoinGecko source**. An autonomous scout ranks Solana tokens by volume, gainers, or trending search with a transparent risk score. A read-only portfolio view prices any wallet's holdings live. No transactions are ever created or signed.

> **Data by CoinGecko API** — attribution appears on every screen that shows market data.

## Live demo

- **App:** <https://danzzkeceh4-bit.github.io/longtail-scout/> _(deployed on GitHub Pages from the `gh-pages` branch)_
- **Demo video:** [`demo/demo.mp4`](demo/demo.mp4) (≤ 3 min, no audio, captioned)

## Screenshots

![Token research — SOL memo](demo/screenshot-research.png)
![Autonomous scout — risk-ranked list](demo/screenshot-scout.png)
![Portfolio — read-only holdings with concentration alert](demo/screenshot-portfolio.png)

## Features

### 1. 🔍 Token research (chat-style memo)
- Input: ticker, CoinGecko id, or Solana mint address (e.g. `SOL`, `JUP`, `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`).
- Resolves tickers safely: exact id → exact name → best-ranked exact symbol (so `SOL` finds Solana, not a meme coin that happens to share the symbol).
- Pulls live market data and writes a memo with four sections: **Snapshot**, **Why did it move? (24h)**, **Risk assessment**, **What to watch next** — plus a verdict (BULLISH / BEARISH / NEUTRAL / HIGH RISK) and a 0–100 risk score whose contributing factors are listed one by one.
- Every number is traceable: the memo lists the exact CoinGecko endpoints it came from.

### 2. 🤖 Autonomous scout
- Modes: **Top volume**, **Top gainers**, **Trending** (CoinGecko trending search).
- Ranks Solana-ecosystem tokens with a transparent risk score (market cap, FDV/market-cap ratio, turnover, ATH drawdown, circulating supply) and a one-line reason per token.
- Refresh button + auto-refresh every 2 minutes. Stablecoins and wrapped majors are filtered out so long-tail tokens surface.
- **With a CoinGecko Analyst key** it switches to live onchain trending pools (`/onchain/networks/solana/pools/trending`) with liquidity-based risk flags. Without a key it degrades gracefully to public market data and says so in the UI.

### 3. 👛 Portfolio (read-only)
- Connect a wallet via Phantom/Solflare (wallet-adapter) or paste any Solana address.
- Reads SPL token accounts via Solana RPC, prices the top 10 holdings with CoinGecko, shows total value and a **concentration alert** when one token exceeds 50% of the portfolio.
- Never creates, signs, or sends a transaction. Unlisted mints show `n/a` instead of a made-up price.

## How CoinGecko API is used

All data flows through `src/lib/coingecko.ts` (cached 60–300 s, one polite retry on rate limits).

| Feature | Endpoint | Key needed? |
|---|---|---|
| Token search / resolve | `GET /search` | No |
| Market data, memo, scout | `GET /coins/markets?category=solana-ecosystem` | No |
| Token detail | `GET /coins/{id}` | No |
| Mint → coin | `GET /coins/solana/contract/{mint}` | No |
| Prices | `GET /simple/price` | No |
| Trending | `GET /search/trending` | No |
| Trending pools (scout, key mode) | `GET /onchain/networks/solana/pools/trending` | **Yes — Analyst/Pro** |
| Onchain token (mint/freeze authority) | `GET /onchain/networks/solana/tokens/{mint}` | **Yes — Analyst/Pro** |
| Holder concentration | `GET /onchain/networks/solana/tokens/{mint}/holders` | **Yes — Analyst/Pro** |

Without an API key the app runs entirely on the **public demo API** (`https://api.coingecko.com/api/v3`). Onchain endpoints return 401 without a key — the app detects that and falls back to public data with an explanatory notice instead of crashing. Set `VITE_COINGECKO_API_KEY` + `VITE_COINGECKO_API_BASE_URL=https://pro-api.coingecko.com/api/v3` to unlock the onchain features.

## How Solana is used

- **Token research:** mint addresses resolve through CoinGecko's Solana contract endpoint; the memo reports mint/freeze authority status when the onchain endpoint is available.
- **Portfolio:** `@solana/web3.js` reads token accounts (`getParsedTokenAccountsByOwner`, Token + Token-2022 programs) and SOL balance from mainnet-beta RPC — read-only, no signer, no transactions.
- **Wallet:** `@solana/wallet-adapter-react` + Phantom/Solflare adapters for optional connect (read-only). The app works fully without connecting a wallet.

## The analysis engine (no LLM key required)

The memo is produced by a **deterministic grounded engine** (`src/lib/analysis.ts`): every figure comes from a real CoinGecko response passed in — the engine never invents a price, cap, or volume. The risk score is a transparent heuristic with each contributing factor listed.

Optionally, if `VITE_LLM_BASE_URL` + `VITE_LLM_API_KEY` + `VITE_LLM_MODEL` are set (any OpenAI-compatible endpoint), a button appears to rewrite the memo prose with an LLM. The numbers stay pinned to the grounded memo — the LLM only polishes prose and may not add facts.

## Run locally

```bash
npm install
cp .env.example .env   # optional: add COINGECKO_API_KEY / LLM keys
npm run dev            # http://localhost:5173
```

Production build:

```bash
npm run build
npm run preview        # serves the production build
```

### Environment variables

See [`.env.example`](.env.example). All variables are `VITE_`-prefixed (client-side). **Never commit a real key** — `.env` is gitignored. The app runs with zero keys configured.

| Variable | Purpose | Default |
|---|---|---|
| `VITE_COINGECKO_API_BASE_URL` | CoinGecko base URL | `https://api.coingecko.com/api/v3` |
| `VITE_COINGECKO_API_KEY` | Analyst/Pro key (unlocks onchain endpoints) | _(unset)_ |
| `VITE_SOLANA_RPC_URL` | Solana RPC endpoint | `https://api.mainnet-beta.solana.com` |
| `VITE_LLM_BASE_URL` / `VITE_LLM_API_KEY` / `VITE_LLM_MODEL` | Optional LLM memo polish | _(unset)_ |

## Project structure

```
src/
  lib/
    coingecko.ts   # CoinGecko client: cache, key detection, graceful degrade
    analysis.ts    # deterministic grounded memo + transparent risk scoring
    solana.ts      # read-only portfolio helpers (web3.js)
    llm.ts         # optional OpenAI-compatible LLM enhancement
  components/
    Research.tsx   # token research + memo
    Scout.tsx      # autonomous risk-ranked scout
    Portfolio.tsx  # read-only wallet portfolio + concentration alerts
  App.tsx          # tabs + wallet providers
demo/
  demo.mp4                 # ≤3 min captioned demo video
  screenshot-research.png
  screenshot-scout.png
  screenshot-portfolio.png
```

## Known limitations

- The public demo API is rate-limited; the app caches aggressively and retries once, but rapid clicking can still show a rate-limit notice with a Retry button.
- Onchain data (holders, mint/freeze authority, trending pools) requires a CoinGecko Analyst/Pro key — see the table above.
- `coins/markets?category=solana-ecosystem` includes some multichain tokens (e.g. LINK, AAVE) because CoinGecko lists them in the Solana ecosystem; stablecoins and wrapped majors are filtered out by the scout.

## License

MIT. Not financial advice — memos are data summaries, not investment recommendations.
