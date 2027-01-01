import { act, type H } from '../model'
import { btn } from '../controls'

type Point = { x: number; y: number }
export function graphControls(
  h: H,
  positions: Map<string, Point>,
  width: number,
  height: number,
  zoom: number,
  set: (n: number) => void,
) {
  function center(x: number, y: number) {
    const viewport = document.querySelector<HTMLElement>('.mapscroll')
    if (viewport) viewport.scrollTo(x * zoom - viewport.clientWidth / 2, y * zoom - viewport.clientHeight / 2)
  }
  const overview = zoom > 1 || height > 500 || width > 800
  return h.div.class('zoom').children(
    overview
      ? h.svg
          .attrs({
            width: '94',
            height: '48',
            viewBox: '0 0 94 48',
            role: 'img',
            'aria-label': 'Graph overview',
            cursor: 'crosshair',
          })
          .on('pointerdown', (p) => {
            const rect = document.getElementById('mini-map')!.getBoundingClientRect()
            return act(() =>
              center((width * (p.x - rect.left)) / rect.width, (height * (p.y - rect.top)) / rect.height),
            )
          })
          .attr('id', 'mini-map')
          .children(
            h.rect.attrs({ width: '94', height: '48', rx: '5', fill: 'var(--base)' }),
            ...Array.from(positions.values(), (p) =>
              h.rect.attrs({
                x: String((94 * p.x) / width - 5),
                y: String((48 * p.y) / height - 1),
                width: '10',
                height: '2',
                fill: 'var(--purple)',
              }),
            ),
          )
      : null,
    btn(h, '−', () => set(Math.max(0.25, zoom - 0.15))).attr('aria-label', 'Zoom out'),
    btn(h, Math.round(zoom * 100) + '%', () => set(1)).attr('aria-label', 'Reset zoom'),
    btn(h, '+', () => set(Math.min(2, zoom + 0.15))).attr('aria-label', 'Zoom in'),
    btn(h, 'Fit', () => {
      const viewport = document.querySelector<HTMLElement>('.mapscroll')
      if (viewport)
        set(Math.max(0.05, Math.min(viewport.clientWidth / width, (window.innerHeight * 0.65) / height)))
    }),
  )
}

// Touch and trackpad scrolling are native. Dragging the empty canvas also pans with a mouse.
document.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || !(event.target instanceof SVGSVGElement)) return
  const viewport = event.target.closest<HTMLElement>('.mapscroll')
  if (!viewport) return
  event.preventDefault()
  viewport.setPointerCapture(event.pointerId)
  const move = (e: PointerEvent) => viewport.scrollBy(-e.movementX, -e.movementY)
  viewport.addEventListener('pointermove', move)
  viewport.addEventListener('lostpointercapture', () => viewport.removeEventListener('pointermove', move), {
    once: true,
  })
})
