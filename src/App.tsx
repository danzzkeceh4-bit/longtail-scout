import { useMemo, useState } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets';
import { clusterApiUrl } from '@solana/web3.js';
import '@solana/wallet-adapter-react-ui/styles.css';
import Research from './components/Research';
import Scout from './components/Scout';
import Portfolio from './components/Portfolio';
import { CG_ATTRIBUTION, HAS_CG_KEY } from './lib/coingecko';
import { LLM_ENABLED } from './lib/llm';
import { SOLANA_RPC } from './lib/solana';

type Tab = 'research' | 'scout' | 'portfolio';

export default function App() {
  const [tab, setTab] = useState<Tab>('research');
  const endpoint = useMemo(() => SOLANA_RPC || clusterApiUrl('mainnet-beta'), []);
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <div className="app">
            <header className="hero">
              <div>
                <h1>🔭 Longtail Scout</h1>
                <p>
                  An AI research agent for long-tail Solana tokens — due-diligence memos, an autonomous risk-ranked
                  scout, and a read-only portfolio view. Every number comes from CoinGecko.
                </p>
              </div>
              <div className="badges">
                <span className="badge">Solana · mainnet (read-only)</span>
                <span className="badge">{HAS_CG_KEY ? 'CoinGecko Analyst key active' : 'CoinGecko demo API (no key)'}</span>
                <span className="badge">{LLM_ENABLED ? 'LLM enhancement on' : 'Grounded engine (no LLM key needed)'}</span>
              </div>
            </header>

            <nav className="tabs" role="tablist" aria-label="Longtail Scout sections">
              {(
                [
                  ['research', '🔍 Token research'],
                  ['scout', '🤖 Autonomous scout'],
                  ['portfolio', '👛 Portfolio (read-only)'],
                ] as [Tab, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? 'active' : ''}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </nav>

            <main>
              {tab === 'research' && <Research />}
              {tab === 'scout' && <Scout />}
              {tab === 'portfolio' && <Portfolio />}
            </main>

            <footer>
              <p>
                {CG_ATTRIBUTION} · Longtail Scout is a hackathon project built 10–15 Dec 2026 for the Superteam Earn ×
                CoinGecko “AI Agents with CoinGecko Data” track. Not financial advice.
              </p>
              <p className="muted small">
                No transactions are ever created or signed. Wallet connection is read-only (balances + token accounts).
              </p>
            </footer>
          </div>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
