// CoinGecko API client for Longtail Scout.
// Works WITHOUT an API key against the public demo API
// (https://api.coingecko.com/api/v3). Onchain (GeckoTerminal) endpoints
// require an Analyst/Pro key: when no key is configured they degrade
// gracefully and the UI falls back to public endpoints.
// With a key, set VITE_COINGECKO_API_KEY + VITE_COINGECKO_API_BASE_URL
// (default Pro base https://pro-api.coingecko.com/api/v3) and the onchain
// endpoints + higher rate limits unlock automatically.

export const CG_BASE =
  (import.meta.env.VITE_COINGECKO_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
  'https://api.coingecko.com/api/v3';

export const CG_KEY = (import.meta.env.VITE_COINGECKO_API_KEY as string | undefined) || '';
export const HAS_CG_KEY = CG_KEY.length > 0;
export const IS_PRO_BASE = CG_BASE.includes('pro-api.coingecko.com');

export const CG_ATTRIBUTION = 'Data by CoinGecko API';

export interface CgError {
  status: number;
  message: string;
  endpoint: string;
}

type CacheEntry = { at: number; data: unknown };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 60_000; // 60s cache — keeps us far under the demo rate limit

export function cgUrl(path: string): string {
  return `${CG_BASE}${path}`;
}

export async function cgFetch<T>(path: string, opts?: { ttlMs?: number }): Promise<T> {
  const url = cgUrl(path);
  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < (opts?.ttlMs ?? TTL_MS)) {
    return cached.data as T;
  }
  const headers: Record<string, string> = { accept: 'application/json' };
  if (CG_KEY) headers['x-cg-pro-api-key'] = CG_KEY;
  else if (IS_PRO_BASE) {
    // Pro base without a key is a misconfiguration, not a crash.
    throw Object.assign(new Error('Pro base URL configured but no API key set.'), {
      status: 0, endpoint: path,
    } as CgError);
  }
  // CoinGecko error responses (e.g. 429) omit CORS headers, so in the browser
  // they surface as a network TypeError rather than a readable status.
  // Retry once after a short wait on both a 429 and a network failure.
  const doFetch = async (): Promise<Response> => fetch(url, { headers });
  let res: Response;
  try {
    res = await doFetch();
  } catch {
    await new Promise((r) => setTimeout(r, 8_000));
    try {
      res = await doFetch();
    } catch (e2) {
      throw Object.assign(new Error(`Network error reaching CoinGecko: ${(e2 as Error).message}`), {
        status: 0, endpoint: path,
      } as CgError);
    }
  }
  // Demo API rate limit: one polite retry after the advertised wait (max 15s).
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after') ?? '0');
    const waitMs = Math.min(Math.max(retryAfter * 1000, 5_000), 15_000);
    await new Promise((r) => setTimeout(r, waitMs));
    try {
      res = await fetch(url, { headers });
    } catch (e) {
      throw Object.assign(new Error(`Network error reaching CoinGecko: ${(e as Error).message}`), {
        status: 0, endpoint: path,
      } as CgError);
    }
  }
  if (!res.ok) {
    let msg = `CoinGecko ${res.status}`;
    try {
      const body = await res.json();
      if (body?.status?.error_message) msg = body.status.error_message;
    } catch {
      /* ignore */
    }
    const err = Object.assign(new Error(msg), { status: res.status, endpoint: path } as CgError);
    throw err;
  }
  const data = (await res.json()) as T;
  cache.set(url, { at: Date.now(), data });
  return data;
}

/** True when an error means "this endpoint needs an API key". */
export function isKeyRequiredError(e: unknown): boolean {
  const s = (e as CgError)?.status;
  return s === 401 || s === 403;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number | null;
  market_cap_rank: number | null;
  fully_diluted_valuation: number | null;
  total_volume: number;
  high_24h: number | null;
  low_24h: number | null;
  price_change_percentage_24h: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  circulating_supply: number | null;
  total_supply: number | null;
  max_supply: number | null;
  ath: number | null;
  ath_change_percentage: number | null;
  atl: number | null;
}

export interface CoinDetail {
  id: string;
  symbol: string;
  name: string;
  image?: { thumb?: string; small?: string; large?: string };
  description?: { en?: string };
  links?: { homepage?: string[]; blockchain_site?: string[]; twitter_screen_name?: string; telegram_channel_identifier?: string };
  categories?: string[];
  market_cap_rank?: number | null;
  market_data?: {
    current_price?: { usd?: number };
    market_cap?: { usd?: number | null };
    fully_diluted_valuation?: { usd?: number | null };
    total_volume?: { usd?: number | null };
    high_24h?: { usd?: number | null };
    low_24h?: { usd?: number | null };
    price_change_percentage_24h?: number | null;
    price_change_percentage_7d?: number | null;
    price_change_percentage_30d?: number | null;
    price_change_percentage_1y?: number | null;
    circulating_supply?: number | null;
    total_supply?: number | null;
    max_supply?: number | null;
    ath?: { usd?: number | null };
    ath_change_percentage?: { usd?: number | null };
    ath_date?: { usd?: string | null };
    atl?: { usd?: number | null };
  };
  platforms?: Record<string, string>;
  detail_platforms?: Record<string, { decimal_place?: number; contract_address?: string }>;
  community_data?: { twitter_followers?: number | null; telegram_channel_user_count?: number | null };
  developer_data?: { stars?: number | null; forks?: number | null; commit_count_4_weeks?: number | null };
  sentiment_votes_up_percentage?: number | null;
  sentiment_votes_down_percentage?: number | null;
}

export interface TrendingItem {
  id: string;
  coin_id: number;
  name: string;
  symbol: string;
  market_cap_rank: number | null;
  thumb: string;
  price_btc: number;
  score: number;
  data?: {
    price?: number;
    price_change_percentage_24h?: { usd?: number };
    market_cap?: string;
    total_volume?: string;
    sparkline?: string;
  };
}

export interface OnchainPool {
  id: string;
  type: string;
  attributes: {
    base_token_price_usd?: string;
    quote_token_price_usd?: string;
    address?: string;
    name?: string;
    base_token_price_native_currency?: string;
    quote_token_price_native_currency?: string;
    pool_created_at?: string;
    fdv_usd?: string;
    market_cap_usd?: string;
    price_change_percentage?: { h1?: string; h24?: string };
    transactions?: { h1?: { buys?: number; sells?: number }; h24?: { buys?: number; sells?: number } };
    volume_usd?: { h24?: string };
    reserve_in_usd?: string;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
  };
}

export interface OnchainToken {
  id: string;
  type: string;
  attributes: {
    address?: string;
    name?: string;
    symbol?: string;
    decimals?: number;
    total_supply?: string;
    price_usd?: string;
    fdv_usd?: string;
    total_reserve_in_usd?: string;
    volume_usd?: { h24?: string };
    market_cap_usd?: string;
    mint_authority?: string | null;
    freeze_authority?: string | null;
  };
}

// ---------------------------------------------------------------------------
// Public endpoints (work without a key)
// ---------------------------------------------------------------------------

export async function searchCoins(query: string): Promise<{ coins: { id: string; name: string; symbol: string; market_cap_rank: number | null; thumb: string }[] }> {
  return cgFetch(`/search?query=${encodeURIComponent(query)}`);
}

export async function getTrending(): Promise<{ coins: { item: TrendingItem }[] }> {
  return cgFetch('/search/trending', { ttlMs: 120_000 });
}

export async function getMarkets(params: {
  ids?: string;
  category?: string;
  order?: string;
  perPage?: number;
  page?: number;
  priceChange?: string;
}): Promise<MarketCoin[]> {
  const q = new URLSearchParams({
    vs_currency: 'usd',
    order: params.order ?? 'market_cap_desc',
    per_page: String(params.perPage ?? 50),
    page: String(params.page ?? 1),
    sparkline: 'false',
    price_change_percentage: params.priceChange ?? '24h,7d',
  });
  if (params.ids) q.set('ids', params.ids);
  if (params.category) q.set('category', params.category);
  return cgFetch(`/coins/markets?${q.toString()}`, { ttlMs: 300_000 });
}

export async function getSimplePrice(ids: string[]): Promise<Record<string, { usd: number; usd_24h_change?: number }>> {
  return cgFetch(
    `/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=usd&include_24hr_change=true`,
  );
}

export async function getCoin(id: string): Promise<CoinDetail> {
  return cgFetch(
    `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=true&developer_data=true`,
    { ttlMs: 120_000 },
  );
}

export async function getCoinByContract(mint: string): Promise<CoinDetail> {
  return cgFetch(`/coins/solana/contract/${encodeURIComponent(mint)}`, { ttlMs: 120_000 });
}

export async function getMarketChart(id: string, days: number): Promise<{ prices: [number, number][] }> {
  return cgFetch(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`, {
    ttlMs: 300_000,
  });
}

// ---------------------------------------------------------------------------
// Onchain endpoints (require an Analyst/Pro key — degrade gracefully)
// ---------------------------------------------------------------------------

export async function getTrendingPools(): Promise<{ data: OnchainPool[] }> {
  return cgFetch('/onchain/networks/solana/pools/trending?include=base_token,quote_token');
}

export async function getOnchainToken(mint: string): Promise<{ data: OnchainToken }> {
  return cgFetch(`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`);
}

export async function getOnchainTokenPrice(mints: string[]): Promise<{
  data: Record<string, { attributes: { token_prices: Record<string, number> } }>;
}> {
  return cgFetch(`/onchain/simple/networks/solana/token_price/${mints.join(',')}`);
}

export async function getTokenHolders(mint: string): Promise<{ data: unknown[]; meta?: { page?: { total?: number } } }> {
  return cgFetch(`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/holders`);
}
