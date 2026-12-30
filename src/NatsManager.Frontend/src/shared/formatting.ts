export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Number.parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i] ?? 'B'}`;
}

export function formatDateTime(value: string | number | null | undefined, fallback = '—'): string {
  if (!value) return fallback;
  const date = new Date(value);
  const time = date.toLocaleTimeString();
  return date.toLocaleString().replace(time, time.replaceAll(' ', '\u00a0'));
}

export function formatDate(value: string | null | undefined, fallback = '—'): string {
  return value ? new Date(value).toLocaleDateString() : fallback;
}

export function formatTime(value: string | null | undefined, fallback = '—'): string {
  return value ? new Date(value).toLocaleTimeString() : fallback;
}
