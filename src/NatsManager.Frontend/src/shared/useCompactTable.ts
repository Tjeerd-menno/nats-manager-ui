import { useCallback, useState } from 'react';

export function useCompactTable(minWidthRem: number) {
  const [compact, setCompact] = useState(false);
  const ref = useCallback((pane: HTMLDivElement | null) => {
    if (!pane) return;
    const measure = (width: number) => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setCompact(width > 0 && width < minWidthRem * rem);
    };
    measure(pane.clientWidth);
    // The pane's height changes when text is resized without a viewport resize.
    const observer = new ResizeObserver(([entry]) => measure(entry?.contentRect.width ?? pane.clientWidth));
    observer.observe(pane);
    return () => observer.disconnect();
  }, [minWidthRem]);

  return [ref, compact] as const;
}
