import { useCallback, useMemo, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { CG_ATTRIBUTION, getCoinByContract, getSimplePrice } from '../lib/coingecko';
import { fetchHoldings, isValidSolanaAddress } from '../lib/solana';
import type { Holding } from '../lib/solana';
import { fmtPct, fmtUsd } from '../lib/analysis';

const CONCENTRATION_WARN_PCT = 50;

export default function Portfolio() {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const [manualAddress, setManualAddress] = useState('');
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [solBalance, setSolBalance] = useState<number | null>(null);

  const load = useCallback(
    async (address: string) => {
      if (!isValidSolanaAddress(address)) {
        setError('That does not look like a valid Solana address.');
        return;
      }
      setLoading(true);
      setError(null);
      setNotice(null);
      try {
        const raw = await fetchHoldings(address);
        if (raw.length === 0) {
          setNotice('No SPL token accounts with a balance were found for this address.');
        }
        // Price the top 10 holdings by balance count (demo rate limit safety).
        const top = raw.slice(0, 10);
        const priced: Holding[] = [];
        for (const h of top) {
          let coinId: string | null = null;
          let name: string | null = null;
          let symbol: string | null = null;
          let image: string | null = null;
          try {
            const detail = await getCoinByContract(h.mint);
            coinId = detail.id;
            name = detail.name;
            symbol = detail.symbol.toUpperCase();
            image = detail.image?.small ?? null;
          } catch {
            // Unlisted on CoinGecko — keep the mint, price stays n/a.
          }
          priced.push({ ...h, coinId, name, symbol, priceUsd: null, change24h: null, valueUsd: null, image });
        }
        const ids = priced.map((p) => p.coinId).filter((x): x is string => Boolean(x));
        if (ids.length > 0) {
          try {
            const prices = await getSimplePrice(ids);
            for (const p of priced) {
              if (p.coinId && prices[p.coinId]) {
                p.priceUsd = prices[p.coinId].usd;
                p.change24h = prices[p.coinId].usd_24h_change ?? null;
                p.valueUsd = p.amount * p.priceUsd;
              }
            }
          } catch {
            setNotice('Live prices are temporarily unavailable (CoinGecko rate limit). Balances are shown without USD values.');
          }
        }
        priced.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
        setHoldings(priced);
        setLoadedFor(address);
        try {
          const bal = await connection.getBalance(new (await import('@solana/web3.js')).PublicKey(address));
          setSolBalance(bal / 1e9);
        } catch {
          setSolBalance(null);
        }
        if (raw.length > 10) {
          setNotice(`Showing the 10 largest of ${raw.length} token accounts. Prices come from CoinGecko; unlisted mints show n/a.`);
        }
      } catch (e) {
        setError(`Could not load portfolio: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [connection],
  );

  const totalValue = useMemo(
    () => holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0),
    [holdings],
  );
  const topHolding = holdings[0];
  const topShare = topHolding && totalValue > 0 && topHolding.valueUsd != null ? (topHolding.valueUsd / totalValue) * 100 : 0;
  const unpriced = holdings.filter((h) => h.valueUsd == null).length;

  const activeAddress = connected && publicKey ? publicKey.toBase58() : manualAddress.trim();

  return (
    <section>
      <h2>Wallet portfolio — read-only</h2>
      <p className="sub">
        Connect a wallet or paste any Solana address to inspect holdings. This tab never creates, signs or sends a
        transaction — it only reads token accounts and prices them with CoinGecko.
      </p>

      <div className="row">
        <WalletMultiButton />
        {connected && publicKey && (
          <button type="button" onClick={() => load(publicKey.toBase58())} disabled={loading}>
            {loading ? 'Loading…' : 'Load my holdings'}
          </button>
        )}
      </div>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          load(manualAddress.trim());
        }}
      >
        <input
          value={manualAddress}
          onChange={(e) => setManualAddress(e.target.value)}
          placeholder="Or paste a Solana address to inspect (read-only)…"
          aria-label="Solana address to inspect"
          spellCheck={false}
        />
        <button type="submit" disabled={loading}>
          {loading ? 'Loading…' : 'Inspect address'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {loadedFor && (
        <div className="card">
          <p className="muted small">
            Address <code>{loadedFor}</code>
            {solBalance != null && <> · SOL balance: {solBalance.toFixed(4)} SOL</>}
          </p>
          <div className="big-total">
            Total priced value: <strong>{fmtUsd(totalValue)}</strong>
            {unpriced > 0 && <span className="muted"> ({unpriced} holding{unpriced > 1 ? 's' : ''} unpriced — not listed on CoinGecko)</span>}
          </div>
          {topHolding && topShare >= CONCENTRATION_WARN_PCT && (
            <p className="warn">
              ⚠ Concentration alert: {topHolding.name ?? topHolding.mint.slice(0, 8)} is {topShare.toFixed(1)}% of your priced
              portfolio (threshold {CONCENTRATION_WARN_PCT}%). A single-token drawdown would dominate your P&amp;L.
            </p>
          )}
          {topHolding && topShare > 0 && topShare < CONCENTRATION_WARN_PCT && (
            <p className="ok">
              Largest holding is {topShare.toFixed(1)}% of the portfolio — below the {CONCENTRATION_WARN_PCT}% concentration
              threshold.
            </p>
          )}

          {holdings.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Balance</th>
                  <th>Price</th>
                  <th>24h</th>
                  <th>Value</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {holdings.map((h) => (
                  <tr key={h.mint}>
                    <td>
                      <span className="tok">
                        {h.image && <img src={h.image} alt="" width={20} height={20} />}
                        <strong>{h.name ?? 'Unknown token'}</strong>{' '}
                        <span className="muted">{h.symbol ?? h.mint.slice(0, 4) + '…' + h.mint.slice(-4)}</span>
                      </span>
                    </td>
                    <td>{h.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                    <td>{h.priceUsd != null ? fmtUsd(h.priceUsd, h.priceUsd < 0.01 ? 6 : 4) : 'n/a'}</td>
                    <td className={h.change24h != null && h.change24h < 0 ? 'down' : 'up'}>{fmtPct(h.change24h)}</td>
                    <td>{h.valueUsd != null ? fmtUsd(h.valueUsd) : 'n/a'}</td>
                    <td>{h.valueUsd != null && totalValue > 0 ? `${((h.valueUsd / totalValue) * 100).toFixed(1)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="attr">
            {CG_ATTRIBUTION} · Prices via GET /simple/price + GET /coins/solana/contract/&#123;mint&#125; · Balances via Solana
            RPC ({activeAddress ? 'read-only' : ''})
          </p>
        </div>
      )}
    </section>
  );
}
