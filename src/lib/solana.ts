// Read-only Solana portfolio helpers.
// No transactions are ever created or signed. We only read token accounts
// via a public RPC and price them with CoinGecko.

import { Connection, PublicKey } from '@solana/web3.js';

export const SOLANA_RPC =
  (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined) ||
  'https://api.mainnet-beta.solana.com';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

export interface Holding {
  mint: string;
  amount: number; // human-readable token amount
  decimals: number;
  coinId: string | null;
  name: string | null;
  symbol: string | null;
  priceUsd: number | null;
  change24h: number | null;
  valueUsd: number | null;
  image: string | null;
}

export async function fetchHoldings(ownerAddress: string): Promise<{ mint: string; amount: number; decimals: number }[]> {
  const connection = new Connection(SOLANA_RPC, 'confirmed');
  const owner = new PublicKey(ownerAddress);
  const out: { mint: string; amount: number; decimals: number }[] = [];
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const accounts = await connection.getParsedTokenAccountsByOwner(owner, { programId });
    for (const { account } of accounts.value) {
      const info = account.data.parsed?.info;
      if (!info?.tokenAmount) continue;
      const amt = Number(info.tokenAmount.uiAmount ?? 0);
      if (amt > 0) {
        out.push({ mint: info.mint as string, amount: amt, decimals: info.tokenAmount.decimals as number });
      }
    }
  }
  // Largest balances first so pricing budget goes to what matters.
  return out.sort((a, b) => b.amount - a.amount);
}

export function isValidSolanaAddress(addr: string): boolean {
  try {
    // Any 32-byte public key is a valid address — including program-derived
    // addresses (PDAs), which are intentionally off-curve.
    new PublicKey(addr);
    return true;
  } catch {
    return false;
  }
}
