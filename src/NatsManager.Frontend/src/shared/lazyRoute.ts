import { lazy, type ComponentType } from 'react';

export class RouteLoadError extends Error {}

export function lazyRoute(load: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (cause) {
      throw new RouteLoadError('Could not load this page. Check your connection and try again.', { cause });
    }
  });
}
