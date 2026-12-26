import { useRef, type MouseEvent, type PointerEvent } from 'react';

export function useRowActivation(activate: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    start.current = { x: event.clientX, y: event.clientY };
  }

  function onClick(event: MouseEvent<HTMLElement>) {
    const origin = start.current;
    start.current = null;
    const target = event.target as Element;
    const row = event.currentTarget;
    // Menu items rendered in portals still bubble through the React tree.
    if (event.defaultPrevented || !row.contains(target)) return;
    const control = target.closest('button, a, input, select, textarea, label, [role="button"], [contenteditable]');
    if (control && control !== row) return;

    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4) return;
    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(row)) return;
    activate();
  }

  return { onPointerDown, onClick };
}
