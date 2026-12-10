import { useCallback, useState } from 'react';
import {
  CG_ATTRIBUTION,
  HAS_CG_KEY,
  getCoin,
  getCoinByContract,
  getMarkets,
  getOnchainToken,
  getTokenHolders,
  isKeyRequiredError,
  searchCoins,
} from '../lib/coingecko';
import type { CoinDetail, MarketCoin } from '../lib/coingecko';
import { buildMemo, fmtPct, fmtUsd } from '../lib/analysis';
import type { Memo } from '../lib/analysis';
import { LLM_ENABLED, enhanceMemoWithLlm } from '../lib/llm';

const SOL_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const EXAMPLES = [
  { label: 'SOL', value: 'solana' },
  { label: 'JUP (mint)', value: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { label: 'BONK (mint)', value: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { label: 'WIF (mint)', value: 'EKpQGSJtjMFqKZ9KQn2XVorTxo9irUJtp8oHErsoUo' },
];

export default function Research() {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [coin, setCoin] = useState<CoinDetail | null>(null);
  const [market, setMarket] = useState<MarketCoin | null>(null);
  const [memo, setMemo] = useState<Memo | null>(null);
  const [llmText, setLlmText] = useState<string | null>(null);
  const [llmLoading, setLlmLoading] = useState(false);

  const run = useCallback(async (q: string) => {
    const input = q.trim();
    if (!input) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    setCoin(null);
    setMarket(null);
    setMemo(null);
    setLlmText(null);
    try {
      let detail: CoinDetail;
      if (SOL_MINT_RE.test(input)) {
        detail = await getCoinByContract(input);
      } else {
        // Ticker / name / id: resolve via search, prefer an exact symbol match.
        const res = await searchCoins(input);
        if (!res.coins.length) throw new Error(`No CoinGecko coin found for "${input}". Try a ticker (e.g. SOL) or a Solana mint address.`);
        const lower = input.toLowerCase();
        // Priority: exact CoinGecko id > exact name > best-ranked exact symbol
        // match. A bare symbol match alone is dangerous: many meme coins share
        // a symbol with a major coin (e.g. symbol "SOLANA" vs id "solana").
        const byRank = (a: { market_cap_rank: number | null }, b: { market_cap_rank: number | null }) =>
          (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9);
        const hit =
          res.coins.find((c) => c.id.toLowerCase() === lower) ||
          res.coins.find((c) => c.name.toLowerCase() === lower) ||
          [...res.coins].filter((c) => c.symbol.toLowerCase() === lower).sort(byRank)[0] ||
          [...res.coins].sort(byRank)[0];
        detail = await getCoin(hit.id);
      }
      setCoin(detail);

      let mkt: MarketCoin | null = null;
      try {
        const rows = await getMarkets({ ids: detail.id, perPage: 1 });
        mkt = rows[0] ?? null;
      } catch {
        /* markets optional */
      }
      setMarket(mkt);

      // Onchain enrichment — only with an Analyst/Pro key; degrade gracefully.
      let onchain = null;
      let holdersTop10: number | null = null;
      const mint = detail.platforms?.solana;
      if (mint && HAS_CG_KEY) {
        try {
          const t = await getOnchainToken(mint);
          onchain = t.data ?? null;
        } catch (e) {
          if (!isKeyRequiredError(e)) console.warn('onchain token lookup failed', e);
        }
        try {
          const h = await getTokenHolders(mint);
          const rows = (h.data as { attributes?: { balance?: string; percentage?: string } }[]) ?? [];
          const total = rows.reduce((s, r) => s + Number(r.attributes?.percentage ?? 0), 0);
          if (rows.length > 0) holdersTop10 = total;
        } catch (e) {
          if (!isKeyRequiredError(e)) console.warn('holders lookup failed', e);
        }
      } else if (mint && !HAS_CG_KEY) {
        setNotice(
          'Onchain data (holders, mint/freeze authority) needs a CoinGecko Analyst key — the memo below uses public market data only. Set VITE_COINGECKO_API_KEY to unlock it.',
        );
      }

      setMemo(buildMemo(detail, mkt, onchain, holdersTop10));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 429) {
        setError('CoinGecko rate limit hit (demo API). Wait ~60 seconds and try again — results are cached for a minute.');
      } else {
        setError(err.message || 'Research failed.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const onEnhance = async () => {
    if (!memo || !coin) return;
    setLlmLoading(true);
    try {
      const text = memo.sections.map((s) => `## ${s.heading}\n${s.body}`).join('\n\n');
      const out = await enhanceMemoWithLlm(`${memo.title}\nVerdict: ${memo.verdict} — ${memo.verdictReason}\n\n${text}`, coin.name);
      setLlmText(out);
    } catch (e) {
      setError(`LLM enhancement failed: ${(e as Error).message}`);
    } finally {
      setLlmLoading(false);
    }
  };

  const md = coin?.market_data;
  const price = md?.current_price?.usd ?? market?.current_price ?? null;
  const ch24 = md?.price_change_percentage_24h ?? market?.price_change_percentage_24h ?? null;

  return (
    <section>
      <h2>Token research</h2>
      <p className="sub">
        Enter a ticker, a CoinGecko id, or a Solana mint address. The agent pulls live CoinGecko data and writes a
        due-diligence memo where every number is cited to its source endpoint.
      </p>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          run(query);
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. SOL, JUP, or a mint address…"
          aria-label="Token ticker, id or mint address"
          spellCheck={false}
        />
        <button type="submit" disabled={loading}>
          {loading ? 'Researching…' : 'Research'}
        </button>
      </form>

      <div className="chips">
        {EXAMPLES.map((ex) => (
          <button key={ex.label} type="button" className="chip" onClick={() => { setQuery(ex.value); run(ex.value); }}>
            {ex.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="error">
          {error}{' '}
          <button type="button" onClick={() => run(query)} disabled={loading}>
            Retry
          </button>
        </p>
      )}
      {notice && <p className="notice">{notice}</p>}

      {coin && (
        <div className="card">
          <div className="coin-head">
            {coin.image?.large && <img src={coin.image.large} alt="" width={48} height={48} />}
            <div>
              <h3>
                {coin.name} ({coin.symbol.toUpperCase()})
              </h3>
              <p className="muted">
                Rank #{coin.market_cap_rank ?? market?.market_cap_rank ?? 'n/a'} ·{' '}
                {coin.categories?.slice(0, 3).join(' · ') || 'Solana Ecosystem'}
              </p>
            </div>
            <div className="price-block">
              <strong>{price != null ? fmtUsd(price, price < 0.01 ? 6 : 4) : 'n/a'}</strong>
              <span className={ch24 != null && ch24 < 0 ? 'down' : 'up'}>{fmtPct(ch24)} / 24h</span>
            </div>
          </div>

          <dl className="stats">
            <div><dt>Market cap</dt><dd>{fmtUsd(md?.market_cap?.usd ?? market?.market_cap)}</dd></div>
            <div><dt>FDV</dt><dd>{fmtUsd(md?.fully_diluted_valuation?.usd ?? market?.fully_diluted_valuation)}</dd></div>
            <div><dt>24h volume</dt><dd>{fmtUsd(md?.total_volume?.usd ?? market?.total_volume)}</dd></div>
            <div><dt>24h range</dt><dd>{md?.low_24h?.usd != null ? `${fmtUsd(md.low_24h.usd, (price ?? 1) < 0.01 ? 8 : 4)} – ${fmtUsd(md.high_24h?.usd ?? 0, (price ?? 1) < 0.01 ? 8 : 4)}` : 'n/a'}</dd></div>
            <div><dt>ATH</dt><dd>{fmtUsd(md?.ath?.usd ?? market?.ath)} ({fmtPct(md?.ath_change_percentage?.usd ?? market?.ath_change_percentage)})</dd></div>
            <div><dt>Circulating</dt><dd>{md?.circulating_supply != null ? md.circulating_supply.toLocaleString() : 'n/a'}</dd></div>
          </dl>
          <p className="attr">{CG_ATTRIBUTION} · <a href={`https://www.coingecko.com/en/coins/${coin.id}`} target="_blank" rel="noreferrer">CoinGecko page ↗</a></p>
        </div>
      )}

      {memo && (
        <div className="card memo">
          <div className="memo-head">
            <h3>{memo.title}</h3>
            <span className={`verdict v-${memo.verdict.replace(' ', '-')}`}>{memo.verdict}</span>
          </div>
          <p>{memo.verdictReason}</p>
          <p>
            <strong>Risk score: {memo.riskScore}/100 ({memo.riskLabel})</strong>
          </p>
          {memo.sections.map((s) => (
            <div key={s.heading}>
              <h4>{s.heading}</h4>
              <p>{s.body}</p>
            </div>
          ))}
          <h4>Sources</h4>
          <ul>
            {memo.sources.map((s) => (
              <li key={s.endpoint}>
                {s.label} — <code>{s.endpoint}</code>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Generated {new Date(memo.generatedAt).toLocaleString()} by the {memo.engine} engine. Not financial advice.
          </p>
          {LLM_ENABLED && !llmText && (
            <button type="button" onClick={onEnhance} disabled={llmLoading}>
              {llmLoading ? 'Enhancing…' : 'Enhance memo with LLM'}
            </button>
          )}
          {llmText && (
            <div>
              <h4>LLM-enhanced version</h4>
              <p style={{ whiteSpace: 'pre-wrap' }}>{llmText}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
