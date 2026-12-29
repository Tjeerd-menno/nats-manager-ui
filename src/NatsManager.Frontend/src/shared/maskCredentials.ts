const SENSITIVE_KEY_PATTERN = '"(?:password|secret|token|api[_-]?key|authorization|credential|private[_-]?key)"';
const SENSITIVE_PATTERNS = new RegExp(`(${SENSITIVE_KEY_PATTERN})\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"`, 'gi');
const SENSITIVE_PATTERNS_STICKY = new RegExp(`(${SENSITIVE_KEY_PATTERN})\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"`, 'iy');
const SENSITIVE_KEY_ONLY = new RegExp(SENSITIVE_KEY_PATTERN, 'gi');
// Longest matched key token is `"authorization"` (15 characters).
const MAX_SENSITIVE_KEY_TOKEN_LENGTH = 15;

export function maskCredentials(text: string): string {
  if (!text.includes('"')) return text;
  return text.replace(SENSITIVE_PATTERNS, '$1: "***REDACTED***"');
}

export interface MaskedPrefixResult {
  text: string;
  truncated: boolean;
}

/**
 * Equivalent to `const r = maskCredentials(text); return { text: r.slice(0, maxLength), truncated: r.length > maxLength };`
 * while avoiding regex scanning far past `maxLength` on large payloads.
 */
export function maskCredentialsPrefix(text: string, maxLength: number): MaskedPrefixResult {
  if (maxLength <= 0) {
    return { text: '', truncated: text.length > 0 };
  }
  if (text.length <= maxLength) {
    const redacted = maskCredentials(text);
    return redacted.length > maxLength
      ? { text: redacted.slice(0, maxLength), truncated: true }
      : { text: redacted, truncated: false };
  }

  let rawPos = 0;
  let outLen = 0;
  const chunks: string[] = [];

  while (rawPos < text.length) {
    const needed = maxLength - outLen + 1;
    const windowEnd = Math.min(text.length, rawPos + needed + MAX_SENSITIVE_KEY_TOKEN_LENGTH);
    const windowSlice = text.slice(rawPos, windowEnd);

    let matchedStart = -1;
    let matchedEnd = -1;
    let matchedKey = '';

    if (windowSlice.includes('"')) {
      SENSITIVE_KEY_ONLY.lastIndex = 0;
      let keyMatch: RegExpExecArray | null;
      while ((keyMatch = SENSITIVE_KEY_ONLY.exec(windowSlice)) !== null) {
        if (keyMatch.index >= needed) break;
        const absStart = rawPos + keyMatch.index;
        SENSITIVE_PATTERNS_STICKY.lastIndex = absStart;
        const fullMatch = SENSITIVE_PATTERNS_STICKY.exec(text);
        if (fullMatch) {
          matchedStart = absStart;
          matchedEnd = SENSITIVE_PATTERNS_STICKY.lastIndex;
          matchedKey = fullMatch[1]!;
          break;
        }
        // Resume just after the rejected candidate's opening quote so an overlapping
        // key sharing its closing quote (e.g. `"password"token":"secret"`) is still checked.
        SENSITIVE_KEY_ONLY.lastIndex = keyMatch.index + 1;
      }
    }

    if (matchedStart === -1) {
      const copyEnd = Math.min(text.length, rawPos + needed);
      const literal = text.slice(rawPos, copyEnd);
      chunks.push(literal);
      outLen += literal.length;
      rawPos = copyEnd;
      if (outLen > maxLength) {
        const combined = chunks.length === 1 ? chunks[0]! : chunks.join('');
        return { text: combined.slice(0, maxLength), truncated: true };
      }
      continue;
    }

    if (matchedStart > rawPos) {
      const prefix = text.slice(rawPos, matchedStart);
      chunks.push(prefix);
      outLen += prefix.length;
    }

    const replacement = `${matchedKey}: "***REDACTED***"`;
    chunks.push(replacement);
    outLen += replacement.length;
    rawPos = matchedEnd;

    if (outLen > maxLength) {
      const combined = chunks.length === 1 ? chunks[0]! : chunks.join('');
      return { text: combined.slice(0, maxLength), truncated: true };
    }
  }

  const combined = chunks.length === 1 ? chunks[0]! : chunks.join('');
  return { text: combined, truncated: false };
}
