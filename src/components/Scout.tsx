import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CG_ATTRIBUTION,
  HAS_CG_KEY,
  getMarkets,
  getTrending,
  getTrendingPools,
  isKeyRequiredError,
} from '../lib/coingecko';
import type { MarketCoin, TrendingItem } from '../lib/coingecko';
import { fmtPct, fmtUsd, scoreRisk } from '../lib/analysis';

interface ScoutRow {
  key: string;
  name: string;
  symbol: string;
  image?: string;
  price: number | null;
  change24h: number | null;
  volume24h: number | null;
  mcap: number | null;
  fdv: number | null;
  risk: number;
  riskLabel: string;
  reason: string;
  source: string;
  coinId?: string;
}

// Stablecoins and wrapped majors dominate raw volume — a long-tail scout
// filters them out so genuinely small tokens surface.
const STABLE_SYMBOLS = new Set([
  'usdt', 'usdc', 'dai', 'usds', 'usd1', 'usdg', 'usde', 'fdusd', 'tusd', 'usdp', 'pyusd',
  'usdd', 'susd', 'usdx', 'gusd', 'eurc', 'eurcv', 'usda', 'usdgo', 'lusd', 'frax', 'crvusd', 'usdtb', 'deusd', 'sofid',
  'wbtc', 'cbbtc', 'weth', 'weeth', 'steth', 'jitosol', 'msol', 'bsol',
]);

function isStableOrWrapped(c: MarketCoin): boolean {
  return STABLE_SYMBOLS.has(c.symbol.toLowerCase());
}

function rowFromMarket(c: MarketCoin): ScoutRow {
  const { score, label } = scoreRisk({
    marketCap: c.market_cap,
    fdv: c.fully_diluted_valuation,
    volume24h: c.total_volume,
    change24h: c.price_change_percentage_24h,
    change7d: c.price_change_percentage_7d_in_currency,
    athDropPct: c.ath_change_percentage,
    circulatingPctOfTotal:
      c.circulating_supply != null && c.total_supply ? c.circulating_supply / c.total_supply : null,
  });
  const turnover = c.total_volume != null && c.market_cap ? c.total_volume / c.market_cap : null;
  const reason =
    c.price_change_percentage_24h != null && c.price_change_percentage_24h > 20
      ? `Surging ${fmtPct(c.price_change_percentage_24h)} in 24h on ${fmtUsd(c.total_volume)} volume.`
      : c.price_change_percentage_24h != null && c.price_change_percentage_24h < -20
        ? `Sharp drop ${fmtPct(c.price_change_percentage_24h)} in 24h — falling knife or capitulation.`
        : turnover != null && turnover > 0.3
          ? `Heavy turnover: 24h volume is ${(turnover * 100).toFixed(0)}% of market cap.`
          : `Market cap ${fmtUsd(c.market_cap)} with ${fmtPct(c.price_change_percentage_24h)} in 24h.`;
  return {
    key: c.id,
    name: c.name,
    symbol: c.symbol.toUpperCase(),
    image: c.image,
    price: c.current_price,
    change24h: c.price_change_percentage_24h,
    volume24h: c.total_volume,
    mcap: c.market_cap,
    fdv: c.fully_diluted_valuation,
    risk: score,
    riskLabel: label,
    reason,
    source: 'coins/markets (solana-ecosystem)',
    coinId: c.id,
  };
}

export default function Scout() {
  const [rows, setRows] = useState<ScoutRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [mode, setMode] = useState<'trending' | 'volume' | 'gainers'>('volume');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [onchainMode, setOnchainMode] = useState(false);
  const timer = useRef<number | null>(null);

  const scan = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      // With an Analyst key: true onchain pool scan (new pools, liquidity, FDV).
      if (HAS_CG_KEY) {
        try {
          const pools = await getTrendingPools();
          const list = pools.data ?? [];
          if (list.length > 0) {
            const mapped: ScoutRow[] = list.slice(0, 20).map((p) => {
              const a = p.attributes;
              const price = a.base_token_price_usd ? Number(a.base_token_price_usd) : null;
              const liq = a.reserve_in_usd ? Number(a.reserve_in_usd) : null;
              const fdv = a.fdv_usd ? Number(a.fdv_usd) : null;
              const ch24 = a.price_change_percentage?.h24 ? Number(a.price_change_percentage.h24) : null;
              const { score, label } = scoreRisk({
                marketCap: a.market_cap_usd ? Number(a.market_cap_usd) : fdv,
                fdv,
                volume24h: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
                change24h: ch24,
                change7d: null,
                athDropPct: null,
                circulatingPctOfTotal: null,
                liquidityUsd: liq,
              });
              return {
                key: p.id,
                name: a.name ?? p.id,
                symbol: '',
                price,
                change24h: ch24,
                volume24h: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
                mcap: a.market_cap_usd ? Number(a.market_cap_usd) : fdv,
                fdv,
                risk: score,
                riskLabel: label,
                reason:
                  liq != null && liq < 50_000
                    ? `New trending pool with only ${fmtUsd(liq)} liquidity — high slippage / rug risk.`
                    : `Trending onchain pool, FDV ${fmtUsd(fdv)}, 24h volume ${fmtUsd(a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null)}.`,
                source: 'onchain/networks/solana/pools/trending',
              };
            });
            setRows(mapped);
            setOnchainMode(true);
            setLastScan(new Date().toISOString());
            setLoading(false);
            return;
          }
        } catch (e) {
          if (!isKeyRequiredError(e)) console.warn('trending pools failed, falling back', e);
          setNotice('Onchain pools endpoint did not return data — falling back to public market scan.');
        }
      }

      // No-key path: rank Solana-ecosystem coins by volume / gainers, plus trending.
      setOnchainMode(false);
      if (mode === 'trending') {
        const t = await getTrending();
        const items: TrendingItem[] = t.coins.map((c) => c.item);
        const ids = items.map((i) => i.id).join(',');
        let markets: MarketCoin[] = [];
        try {
          markets = await getMarkets({ ids, perPage: 15 });
        } catch {
          /* markets optional — fall back to trending payload */
        }
        const byId = new Map(markets.map((m) => [m.id, m]));
        setRows(
          items.slice(0, 15).map((it) => {
            const m = byId.get(it.id);
            if (m) return rowFromMarket(m);
            return {
              key: it.id,
              name: it.name,
              symbol: it.symbol.toUpperCase(),
              image: it.thumb,
              price: it.data?.price ?? null,
              change24h: it.data?.price_change_percentage_24h?.usd ?? null,
              volume24h: null,
              mcap: null,
              fdv: null,
              risk: 40,
              riskLabel: 'Moderate',
              reason: `Trending #${it.market_cap_rank ?? 'n/a'} on CoinGecko search (score ${it.score}). Market data pending — open the Research tab for the full memo.`,
              source: 'search/trending',
              coinId: it.id,
            };
          }),
        );
      } else {
        const order = mode === 'gainers' ? 'price_change_percentage_24h_desc' : 'volume_desc';
        const markets = await getMarkets({ category: 'solana-ecosystem', order, perPage: 50 });
        const filtered = markets.filter((m) => !isStableOrWrapped(m)).slice(0, 20);
        setRows(filtered.map(rowFromMarket));
      }
      setLastScan(new Date().toISOString());
    } catch (e) {
      const err = e as Error & { status?: number };
      setError(err.status === 429 ? 'CoinGecko rate limit hit (demo API). Wait ~60s and retry.' : err.message || 'Scan failed.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (autoRefresh) {
      timer.current = window.setInterval(scan, 120_000);
    } else if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [autoRefresh, scan]);

  return (
    <section>
      <h2>Autonomous scout</h2>
      <p className="sub">
        {HAS_CG_KEY
          ? 'Analyst key detected — scanning live onchain trending pools on Solana.'
          : 'No CoinGecko Analyst key configured, so the scout ranks Solana-ecosystem coins from public market data (volume, gainers, trending search). Add VITE_COINGECKO_API_KEY to scan live onchain pools instead.'}
      </p>

      <div className="row">
        <div className="seg" role="group" aria-label="Scan mode">
          {(['volume', 'gainers', 'trending'] as const).map((m) => (
            <button key={m} type="button" className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
              {m === 'volume' ? 'Top volume' : m === 'gainers' ? 'Top gainers' : 'Trending'}
            </button>
          ))}
        </div>
        <button type="button" onClick={scan} disabled={loading}>
          {loading ? 'Scanning…' : 'Refresh now'}
        </button>
        <label className="check">
          <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
          Auto-refresh every 2 min
        </label>
      </div>

      {error && (
        <p className="error">
          {error}{' '}
          <button type="button" onClick={scan} disabled={loading}>
            Retry
          </button>
        </p>
      )}
      {notice && <p className="notice">{notice}</p>}
      {lastScan && (
        <p className="muted small">
          Last scan {new Date(lastScan).toLocaleString()} · {onchainMode ? 'onchain pools' : 'public market data'} · {rows.length} results
        </p>
      )}

      {rows.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Token</th>
              <th>Price</th>
              <th>24h</th>
              <th>24h vol</th>
              <th>Market cap</th>
              <th>Risk</th>
              <th>Why it is listed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                <td>{i + 1}</td>
                <td>
                  <span className="tok">
                    {r.image && <img src={r.image} alt="" width={20} height={20} />}
                    <strong>{r.name}</strong> <span className="muted">{r.symbol}</span>
                  </span>
                </td>
                <td>{r.price != null ? fmtUsd(r.price, r.price < 0.01 ? 6 : 4) : 'n/a'}</td>
                <td className={r.change24h != null && r.change24h < 0 ? 'down' : 'up'}>{fmtPct(r.change24h)}</td>
                <td>{fmtUsd(r.volume24h)}</td>
                <td>{fmtUsd(r.mcap)}</td>
                <td>
                  <span className={`risk r-${r.riskLabel.toLowerCase()}`}>{r.risk}/100 · {r.riskLabel}</span>
                </td>
                <td className="reason">{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="attr">
        {CG_ATTRIBUTION} · sources: {rows[0]?.source ?? '—'} · Risk score is a transparent heuristic, not financial advice.
      </p>
    </section>
  );
}
