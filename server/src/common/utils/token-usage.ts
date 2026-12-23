/** Total tokens a model call reported, or undefined when the provider sent no usable figure. */
export async function readTotalTokens(usage: unknown): Promise<number | undefined> {
  try {
    const resolved = await usage;
    if (!resolved || typeof resolved !== 'object') return undefined;
    const tokenUsage = resolved as Record<string, unknown>;
    const total = Number(tokenUsage['totalTokens']);
    if (Number.isSafeInteger(total) && total >= 0) return total;
    const input = Number(tokenUsage['inputTokens'] ?? tokenUsage['promptTokens']);
    const output = Number(tokenUsage['outputTokens'] ?? tokenUsage['completionTokens']);
    const sum = input + output;
    return Number.isSafeInteger(sum) && sum >= 0 ? sum : undefined;
  } catch {
    return undefined;
  }
}
