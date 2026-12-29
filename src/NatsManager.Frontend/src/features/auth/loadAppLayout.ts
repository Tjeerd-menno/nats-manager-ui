export const loadAppLayout = () => import('../../shared/AppLayout');

export function preloadAppLayout() {
  // A speculative load must not block authentication. The route handles real load failures.
  void loadAppLayout().catch(() => undefined);
}
