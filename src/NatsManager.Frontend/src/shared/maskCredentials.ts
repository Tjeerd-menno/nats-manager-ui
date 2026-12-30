const SENSITIVE_KEY_PATTERN = '"(?:password|secret|token|api[_-]?key|authorization|credential|private[_-]?key)"';
const SENSITIVE_FIELD = String.raw`(${SENSITIVE_KEY_PATTERN})\s*:\s*"(?:[^"\\]|\\.)*"`;
const SENSITIVE_PATTERNS = new RegExp(SENSITIVE_FIELD, 'gi');
const SENSITIVE_PATTERNS_STICKY = new RegExp(SENSITIVE_FIELD, 'iy');
const SENSITIVE_KEY_ONLY = new RegExp(SENSITIVE_KEY_PATTERN, 'gi');
const MASKED_VALUE = ': "***REDACTED***"';
// Longest matched key token is `"authorization"` (15 characters).
const MAX_SENSITIVE_KEY_TOKEN_LENGTH = 15;

export function maskCredentials(text: string): string {
  if (!text.includes('"')) return text;
  return text.replace(SENSITIVE_PATTERNS, '$1' + MASKED_VALUE);
}

export interface MaskedPrefixResult {
  text: string;
  truncated: boolean;
}

// Search only the preview window, but match a candidate's entire value even if it runs past the cut.
function nextCredential(text: string, start: number, remaining: number, partial: boolean): RegExpExecArray | null | 'incomplete' {
  const end = start + remaining + MAX_SENSITIVE_KEY_TOKEN_LENGTH;
  if (partial && end >= text.length) return 'incomplete';
  const preview = text.slice(start, end);
  if (!preview.includes('"')) return null;

  SENSITIVE_KEY_ONLY.lastIndex = 0;
  let key: RegExpExecArray | null;
  while ((key = SENSITIVE_KEY_ONLY.exec(preview)) !== null) {
    if (key.index >= remaining) break;
    SENSITIVE_PATTERNS_STICKY.lastIndex = start + key.index;
    const field = SENSITIVE_PATTERNS_STICKY.exec(text);
    if (field) return field;
    // The value may continue past the decoded window.
    if (partial) return 'incomplete';

    // A rejected candidate can share its closing quote with the next key.
    SENSITIVE_KEY_ONLY.lastIndex = key.index + 1;
  }
  return null;
}

export function maskCredentialsPrefix(text: string, maxLength: number, readFull?: () => string): MaskedPrefixResult {
  if (maxLength <= 0) return { text: '', truncated: text.length > 0 };
  if (!readFull && text.length <= maxLength) {
    const masked = maskCredentials(text);
    return { text: masked.slice(0, maxLength), truncated: masked.length > maxLength };
  }

  let start = 0;
  let prefix = '';
  while (prefix.length < maxLength && (start < text.length || readFull)) {
    const remaining = maxLength - prefix.length;
    const match = nextCredential(text, start, remaining, !!readFull);
    if (match === 'incomplete') return maskCredentialsPrefix(readFull!(), maxLength);
    if (!match) {
      const end = start + remaining;
      return { text: prefix + text.slice(start, end), truncated: end < text.length };
    }
    prefix += text.slice(start, match.index) + match[1] + MASKED_VALUE;
    start = match.index + match[0].length;
  }

  return { text: prefix.slice(0, maxLength), truncated: prefix.length > maxLength || start < text.length || !!readFull };
}
