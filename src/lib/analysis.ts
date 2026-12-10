// Deterministic grounded analysis engine.
// Every number in a memo comes from a real CoinGecko response passed in —
// the engine never invents prices, caps or volumes. When an LLM key is
// configured, `enhanceWithLlm` may rewrite the memo prose, but the numbers
// stay pinned to the same data object.

import type { CoinDetail, MarketCoin, OnchainToken } from './coingecko';

export interface MemoSource {
  label: string;
  endpoint: string;
}

export interface MemoSection {
  heading: string;
  body: string;
}

export interface Memo {
  title: string;
  verdict: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'HIGH RISK';
  verdictReason: string;
  riskScore: number; // 0-100, higher = riskier
  riskLabel: 'Low' | 'Moderate' | 'High' | 'Extreme';
  sections: MemoSection[];
  sources: MemoSource[];
  generatedAt: string;
  engine: 'grounded-deterministic' | 'llm-enhanced';
}

export function fmtUsd(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  return `$${n.toFixed(digits)}`;
}

export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  return n.toLocaleString('en-US');
}

export interface RiskInputs {
  marketCap: number | null | undefined;
  fdv: number | null | undefined;
  volume24h: number | null | undefined;
  change24h: number | null | undefined;
  change7d: number | null | undefined;
  athDropPct: number | null | undefined; // negative number, e.g. -87
  circulatingPctOfTotal: number | null | undefined; // 0..1
  holderConcentrationTop10Pct?: number | null | undefined; // 0..100, onchain only
  mintAuthorityActive?: boolean | null;
  freezeAuthorityActive?: boolean | null;
  holdersCount?: number | null;
  liquidityUsd?: number | null;
}

/** Transparent 0-100 risk score with a one-line reason per contributing factor. */
export function scoreRisk(r: RiskInputs): { score: number; label: Memo['riskLabel']; factors: string[] } {
  let score = 0;
  const factors: string[] = [];

  if (r.marketCap != null) {
    if (r.marketCap < 1e6) { score += 25; factors.push('Micro-cap (< $1M market cap): +25'); }
    else if (r.marketCap < 10e6) { score += 18; factors.push('Very small cap (< $10M): +18'); }
    else if (r.marketCap < 100e6) { score += 10; factors.push('Small cap (< $100M): +10'); }
    else if (r.marketCap < 1e9) { score += 4; factors.push('Mid cap (< $1B): +4'); }
  } else { score += 12; factors.push('Market cap unknown (unlisted / too new): +12'); }

  if (r.fdv != null && r.marketCap != null && r.marketCap > 0) {
    const ratio = r.fdv / r.marketCap;
    if (ratio > 10) { score += 12; factors.push(`FDV ${ratio.toFixed(1)}x market cap — heavy future dilution: +12`); }
    else if (ratio > 3) { score += 6; factors.push(`FDV ${ratio.toFixed(1)}x market cap — notable unlock overhang: +6`); }
  }
  if (r.circulatingPctOfTotal != null && r.circulatingPctOfTotal < 0.5) {
    score += 8; factors.push(`Only ${(r.circulatingPctOfTotal * 100).toFixed(0)}% of supply circulating: +8`);
  }
  if (r.volume24h != null && r.marketCap != null && r.marketCap > 0) {
    const turnover = r.volume24h / r.marketCap;
    if (turnover < 0.01) { score += 10; factors.push(`24h volume is only ${(turnover * 100).toFixed(2)}% of market cap — illiquid: +10`); }
    else if (turnover < 0.05) { score += 4; factors.push('Thin 24h turnover (< 5% of market cap): +4'); }
  }
  if (r.change24h != null && Math.abs(r.change24h) > 30) {
    score += 8; factors.push(`Extreme 24h move (${fmtPct(r.change24h)}): +8`);
  }
  if (r.athDropPct != null && r.athDropPct < -90) {
    score += 8; factors.push(`Down ${fmtPct(r.athDropPct)} from all-time high: +8`);
  } else if (r.athDropPct != null && r.athDropPct < -70) {
    score += 4; factors.push(`Down ${fmtPct(r.athDropPct)} from all-time high: +4`);
  }
  if (r.holderConcentrationTop10Pct != null) {
    if (r.holderConcentrationTop10Pct > 50) { score += 15; factors.push(`Top 10 holders own ${r.holderConcentrationTop10Pct.toFixed(1)}% of supply: +15`); }
    else if (r.holderConcentrationTop10Pct > 30) { score += 8; factors.push(`Top 10 holders own ${r.holderConcentrationTop10Pct.toFixed(1)}% of supply: +8`); }
  }
  if (r.mintAuthorityActive === true) { score += 12; factors.push('Mint authority still active — supply can be inflated: +12'); }
  if (r.freezeAuthorityActive === true) { score += 10; factors.push('Freeze authority still active — balances can be frozen: +10'); }
  if (r.holdersCount != null && r.holdersCount < 100) {
    score += 6; factors.push(`Only ${fmtNum(r.holdersCount)} holders: +6`);
  }
  if (r.liquidityUsd != null && r.liquidityUsd < 50_000) {
    score += 8; factors.push(`Pool liquidity only ${fmtUsd(r.liquidityUsd)}: +8`);
  }

  const clamped = Math.max(0, Math.min(100, score));
  const label = clamped >= 70 ? 'Extreme' : clamped >= 45 ? 'High' : clamped >= 25 ? 'Moderate' : 'Low';
  return { score: clamped, label, factors };
}

export function buildMemo(
  coin: CoinDetail,
  market: MarketCoin | null,
  onchain: OnchainToken | null,
  holdersTop10Pct: number | null,
): Memo {
  const md = coin.market_data ?? {};
  const price = md.current_price?.usd ?? market?.current_price ?? null;
  const mcap = md.market_cap?.usd ?? market?.market_cap ?? null;
  const fdv = md.fully_diluted_valuation?.usd ?? market?.fully_diluted_valuation ?? null;
  const vol = md.total_volume?.usd ?? market?.total_volume ?? null;
  const ch24 = md.price_change_percentage_24h ?? market?.price_change_percentage_24h ?? null;
  const ch7 = md.price_change_percentage_7d ?? market?.price_change_percentage_7d_in_currency ?? null;
  const ch30 = md.price_change_percentage_30d ?? null;
  const athCh = md.ath_change_percentage?.usd ?? market?.ath_change_percentage ?? null;
  const circ = md.circulating_supply ?? market?.circulating_supply ?? null;
  const total = md.total_supply ?? market?.total_supply ?? null;
  const circPct = circ != null && total != null && total > 0 ? circ / total : null;

  const mintActive =
    onchain?.attributes.mint_authority != null && onchain.attributes.mint_authority !== ''
      ? true
      : onchain?.attributes.mint_authority === null
        ? false
        : null;
  const freezeActive =
    onchain?.attributes.freeze_authority != null && onchain.attributes.freeze_authority !== ''
      ? true
      : onchain?.attributes.freeze_authority === null
        ? false
        : null;

  const { score, label, factors } = scoreRisk({
    marketCap: mcap,
    fdv,
    volume24h: vol,
    change24h: ch24,
    change7d: ch7,
    athDropPct: athCh,
    circulatingPctOfTotal: circPct,
    holderConcentrationTop10Pct: holdersTop10Pct,
    mintAuthorityActive: mintActive,
    freezeAuthorityActive: freezeActive,
    liquidityUsd: onchain?.attributes.total_reserve_in_usd
      ? Number(onchain.attributes.total_reserve_in_usd)
      : null,
  });

  let verdict: Memo['verdict'];
  let verdictReason: string;
  if (score >= 70) {
    verdict = 'HIGH RISK';
    verdictReason = `Risk score ${score}/100 (${label}). The data flags multiple structural risks — treat as speculative only and size accordingly.`;
  } else if (ch24 != null && ch24 > 10 && score < 45) {
    verdict = 'BULLISH';
    verdictReason = `Up ${fmtPct(ch24)} in 24h with a ${label.toLowerCase()}-risk profile (score ${score}/100). Momentum is positive and no major structural red flag fired.`;
  } else if (ch24 != null && ch24 < -10) {
    verdict = 'BEARISH';
    verdictReason = `Down ${fmtPct(ch24)} in 24h. Short-term momentum is negative; check the "Why did it move?" drivers before catching the knife.`;
  } else {
    verdict = 'NEUTRAL';
    verdictReason = `No strong directional signal in the last 24h (${fmtPct(ch24)}) and a ${label.toLowerCase()}-risk profile (score ${score}/100).`;
  }

  const turnover = vol != null && mcap != null && mcap > 0 ? vol / mcap : null;
  const sections: MemoSection[] = [
    {
      heading: 'Snapshot',
      body:
        `${coin.name} (${coin.symbol.toUpperCase()}) trades at ${price != null ? fmtUsd(price, price < 0.01 ? 6 : 4) : 'n/a'} ` +
        `(${fmtPct(ch24)} in 24h, ${fmtPct(ch7)} in 7d, ${fmtPct(ch30)} in 30d). ` +
        `Market cap ${fmtUsd(mcap)} (rank #${coin.market_cap_rank ?? market?.market_cap_rank ?? 'n/a'}), ` +
        `fully diluted valuation ${fmtUsd(fdv)}, 24h volume ${fmtUsd(vol)}` +
        `${turnover != null ? ` — ${(turnover * 100).toFixed(1)}% of market cap turning over daily` : ''}. ` +
        `Circulating supply ${fmtNum(circ)}${total != null ? ` of ${fmtNum(total)} total` : ''}` +
        `${circPct != null ? ` (${(circPct * 100).toFixed(1)}% circulating)` : ''}.`,
    },
    {
      heading: 'Why did it move? (24h)',
      body: whyItMoved({ ch24, ch7, vol, mcap, high24: md.high_24h?.usd ?? market?.high_24h, low24: md.low_24h?.usd ?? market?.low_24h, price }),
    },
    {
      heading: 'Risk assessment',
      body:
        `Risk score ${score}/100 — ${label}. ` +
        (factors.length > 0
          ? `Contributing factors: ${factors.join('; ')}.`
          : 'No risk factor fired on the available data.') +
        (mintActive === true ? ' Mint authority is still active: the team can mint more supply.' : '') +
        (mintActive === false ? ' Mint authority is revoked (good — supply cannot be inflated).' : '') +
        (freezeActive === true ? ' Freeze authority is still active: balances can be frozen by the authority.' : '') +
        (freezeActive === false ? ' Freeze authority is revoked.' : '') +
        (mintActive === null && freezeActive === null
          ? ' Mint/freeze authority status is unavailable without a CoinGecko Analyst key (onchain endpoint).'
          : '') +
        (holdersTop10Pct != null
          ? ` Top 10 holders control ${holdersTop10Pct.toFixed(1)}% of supply.`
          : ' Holder concentration is unavailable without a CoinGecko Analyst key (onchain holders endpoint).'),
    },
    {
      heading: 'What to watch next',
      body:
        `Watch the 24h range (${price != null && md.low_24h?.usd != null ? `${fmtUsd(md.low_24h.usd, 4)} – ${fmtUsd(md.high_24h?.usd ?? 0, 4)}` : 'n/a'}) for a break, ` +
        `volume staying above ${fmtUsd(vol != null ? vol * 0.5 : null)} (half of today's volume) for continuation, ` +
        `and any move in the FDV/market-cap ratio if new supply unlocks. ` +
        `This memo is not financial advice — it is a data summary. Verify every number against the linked sources below.`,
    },
  ];

  const sources: MemoSource[] = [
    { label: `${coin.name} market data`, endpoint: `GET /coins/${coin.id}` },
    { label: 'Solana token markets', endpoint: 'GET /coins/markets?category=solana-ecosystem' },
  ];
  if (onchain) sources.push({ label: 'Onchain token (GeckoTerminal)', endpoint: `GET /onchain/networks/solana/tokens/{mint}` });
  if (holdersTop10Pct != null) sources.push({ label: 'Onchain holders', endpoint: 'GET /onchain/networks/solana/tokens/{mint}/holders' });

  return {
    title: `${coin.name} (${coin.symbol.toUpperCase()}) — due-diligence memo`,
    verdict,
    verdictReason,
    riskScore: score,
    riskLabel: label,
    sections,
    sources,
    generatedAt: new Date().toISOString(),
    engine: 'grounded-deterministic',
  };
}

export function whyItMoved(d: {
  ch24: number | null | undefined;
  ch7: number | null | undefined;
  vol: number | null | undefined;
  mcap: number | null | undefined;
  high24: number | null | undefined;
  low24: number | null | undefined;
  price: number | null | undefined;
}): string {
  const parts: string[] = [];
  if (d.ch24 == null) return 'No 24h price-change data available from CoinGecko for this token.';
  const dir = d.ch24 >= 0 ? 'rose' : 'fell';
  parts.push(`Price ${dir} ${fmtPct(d.ch24)} over the last 24 hours.`);
  if (d.ch7 != null) {
    const sameDir = Math.sign(d.ch7) === Math.sign(d.ch24);
    parts.push(
      sameDir
        ? `The 7-day trend agrees (${fmtPct(d.ch7)}), so this looks like continuation rather than a one-day spike.`
        : `The 7-day trend disagrees (${fmtPct(d.ch7)}), so today looks like a reversal or a sharp counter-move inside a longer trend.`,
    );
  }
  if (d.vol != null && d.mcap != null && d.mcap > 0) {
    const t = d.vol / d.mcap;
    parts.push(
      t > 0.2
        ? `Volume is very heavy at ${(t * 100).toFixed(0)}% of market cap — the move is backed by real trading activity, not thin-book noise.`
        : t > 0.05
          ? `Volume is moderate at ${(t * 100).toFixed(1)}% of market cap.`
          : `Volume is thin at ${(t * 100).toFixed(2)}% of market cap — the move may be exaggerated by low liquidity.`,
    );
  }
  if (d.high24 != null && d.low24 != null && d.price != null && d.high24 > d.low24) {
    const pos = (d.price - d.low24) / (d.high24 - d.low24);
    parts.push(
      pos > 0.8
        ? 'Price is sitting near the top of its 24h range — buyers held the move into the close of the window.'
        : pos < 0.2
          ? 'Price is sitting near the bottom of its 24h range — sellers dominated late in the window.'
          : 'Price is mid-range for the day — no clear intraday exhaustion signal.',
    );
  }
  parts.push(
    'CoinGecko does not attribute moves to news; for a catalyst, check the token’s official channels linked in the coin profile.',
  );
  return parts.join(' ');
}
