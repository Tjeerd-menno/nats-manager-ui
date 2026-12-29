const SENSITIVE_PATTERNS = /("(?:password|secret|token|api[_-]?key|authorization|credential|private[_-]?key)")\s*:\s*"(?:[^"\\]|\\.)*"/gi;

export function maskCredentials(text: string): string {
  return text.replace(SENSITIVE_PATTERNS, '$1: "***REDACTED***"');
}
