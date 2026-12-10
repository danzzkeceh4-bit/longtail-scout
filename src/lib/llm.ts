// Optional LLM enhancement for memos.
// Pluggable OpenAI-compatible client: set VITE_LLM_BASE_URL + VITE_LLM_API_KEY
// + VITE_LLM_MODEL to enable. When unset, the app uses the deterministic
// grounded engine only — no key is ever hard-coded, and no request is made.

export const LLM_BASE = (import.meta.env.VITE_LLM_BASE_URL as string | undefined) || '';
export const LLM_KEY = (import.meta.env.VITE_LLM_API_KEY as string | undefined) || '';
export const LLM_MODEL = (import.meta.env.VITE_LLM_MODEL as string | undefined) || '';
export const LLM_ENABLED = Boolean(LLM_BASE && LLM_KEY && LLM_MODEL);

/**
 * Ask the LLM to rewrite the memo prose. The numeric facts are supplied in
 * the prompt AND the caller keeps the deterministic memo as the source of
 * truth — the rewrite is prose polish only, and the UI always shows both
 * the grounded numbers and the LLM text side by side.
 */
export async function enhanceMemoWithLlm(deterministicMemo: string, coinName: string): Promise<string> {
  if (!LLM_ENABLED) throw new Error('LLM not configured');
  const res = await fetch(`${LLM_BASE.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${LLM_KEY}`,
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'You are a crypto research analyst. Rewrite the provided due-diligence memo in clearer prose. ' +
            'Do NOT change, invent or round any number — keep every figure exactly as given. ' +
            'Do NOT add facts that are not in the memo. End with the line "Not financial advice."',
        },
        { role: 'user', content: `Rewrite this memo about ${coinName}:\n\n${deterministicMemo}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM request failed: ${res.status}`);
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content as string | undefined;
  if (!text) throw new Error('LLM returned no content');
  return text;
}
