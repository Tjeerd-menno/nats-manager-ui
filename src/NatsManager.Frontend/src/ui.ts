import type { IconNode } from 'lucide'
import { Button } from './components/ui/button'
import type { Action, H } from './model'

export function icon(h: H, nodes: IconNode, size = 17) {
  return h.svg
    .attrs({
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-width': '1.75',
      width: String(size),
      height: String(size),
      'aria-hidden': 'true',
    })
    .children(...nodes.map(([tag, attrs]) => h[tag as 'path'].attrs(attrs as Record<string, string>)))
}

export function iconButton(h: H, name: string, action: Action, symbol: IconNode) {
  return Button(h, {
    tone: 'ghost',
    class: 'icon-btn',
    label: name,
    onPress: action,
    children: [icon(h, symbol, 18)],
  }).attr('title', name)
}

export function status(h: H, label: string, warn = false) {
  return h.span.class(warn ? 'status warn' : 'status').children(h.i, label)
}
