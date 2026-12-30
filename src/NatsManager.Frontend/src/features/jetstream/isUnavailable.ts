import { isAxiosError } from 'axios';

// A denied or missing resource must not be shown from the query cache.
export function isUnavailable(error: unknown) {
  return isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0);
}
