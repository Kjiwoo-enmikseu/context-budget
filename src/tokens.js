/**
 * Character-based token estimation, tuned for mixed English/CJK text.
 * Deliberately simple and dependency-free: these are estimates for comparison,
 * not a specific model's tokenizer.
 */

export function estimateTokens(text) {
  const s = String(text || '');
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    } else if (!/\s/.test(ch)) {
      other++;
    }
  }
  return Math.ceil(cjk * 1.0 + other / 4);
}

export function percentOfWindow(tokens, windowTokens) {
  if (!windowTokens) return 0;
  return Math.round((tokens / windowTokens) * 1000) / 10;
}
