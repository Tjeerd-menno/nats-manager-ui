import { X, RefreshCw, Search } from 'lucide'
import { Input } from './components/ui/input'
import { Button } from './components/ui/button'
import { act, app, close, d, refresh, setPage, type H, type Cell } from './model'
import { icon, iconButton } from './ui'
import type { PaginatedResult, DataFreshness } from './api/types'

export function btn(h: H, name: string, run: () => void, primary = false, disabled = false) {
  return Button(h, {
    tone: primary ? 'primary' : 'neutral',
    class: 'btn',
    onPress: act(run),
    children: name,
    disabled: disabled || app.saving,
  })
}
export function link(h: H, label: string, url: string) {
  return h.a.class('link').attr('href', url).children(label)
}
export function action(h: H, label: string, run: () => void) {
  return h.button.class('link').on('click', act(run)).children(label)
}
export function title(h: H, name: string, ...tools: Cell[]) {
  return h.div.class('title').children(h.h1.children(name), h.div.class('actions').children(...tools))
}
export function table(h: H, headers: string[], rows: (Cell | number)[][], empty = 'No matches') {
  return h.div
    .class('scroll responsive')
    .children(
      h.table.children(
        h.thead.children(h.tr.children(...headers.map((s) => h.th.children(s)))),
        h.tbody.children(
          ...rows.map((row) =>
            h.tr.children(
              ...row.map((cell, i) =>
                h.td
                  .attr('data-label', headers[i])
                  .children(typeof cell === 'number' ? cell.toLocaleString() : cell),
              ),
            ),
          ),
        ),
      ),
      rows.length ? null : h.p.class('empty').children(empty),
    )
}
export function facts(h: H, values: Record<string, unknown>) {
  return h.div
    .class('facts')
    .children(
      ...Object.entries(values).map(([k, v]) =>
        h.div.children(
          h.small.children(k),
          h.strong.children(typeof v === 'number' ? v.toLocaleString() : String(v ?? '—')),
        ),
      ),
    )
}
export function field(h: H, key: string, label: string, placeholder = '', type = 'text', locked = false) {
  const value = d()[key] ?? ''
  const onUpdate = ({ value }: { value: string }) =>
    act(() => {
      d()[key] = value
    })
  return h.label
    .class('control', type === 'area' && 'wide')
    .children(
      label,
      type === 'area'
        ? h.textarea.attrs({ rows: '5', placeholder, 'aria-label': label }).value(value).on('input', onUpdate)
        : Input(h, { class: 'field', value, label, placeholder, disabled: locked || app.saving, onUpdate }).attr(
            'type',
            type,
          ),
    )
}
export function choice(
  h: H,
  key: string,
  label: string,
  items: (string | [string, string])[],
  onChange?: () => void,
) {
  const opts = items.map((i) => (typeof i === 'string' ? [i, i] : i))
  return h.label.class('control').children(
    label,
    h.select
      .attr('aria-label', label)
      .value(d()[key] ?? opts[0]?.[0] ?? '')
      .on('change', (p) =>
        act(() => {
          d()[key] = p.value
          onChange?.()
        }),
      )
      .children(...opts.map(([id, name]) => h.option.attr('value', id).children(name))),
  )
}
export function check(h: H, key: string, label: string) {
  return h.label.class('check').children(
    h.input
      .attr('type', 'checkbox')
      .checked(d()[key] === 'true')
      .on('change', (p) =>
        act(() => {
          d()[key] = String(p.checked)
        }),
      ),
    label,
  )
}
export function filter(h: H, what: string) {
  const label = 'Search ' + what
  return h.div.class('find').children(
    icon(h, Search, 16),
    Input(h, {
      class: 'search',
      label,
      disabled: !!app.dialog,
      placeholder: label + '...',
      value: app.search,
      onUpdate: ({ value }) =>
        act(() => {
          app.search = value
          setPage(1)
        }),
    }),
  )
}
export function modal(h: H, fields: Cell[], submit?: string, run?: () => void, disabled = false) {
  return h.dialog
    .class('panel popup')
    .attr('aria-label', app.dialog)
    .children(
      h.div.class('between').children(
        h.h2.children(app.dialog),
        iconButton(
          h,
          'Close dialog',
          act(() => {
            if (!app.saving) close()
          }),
          X,
        ),
      ),
      h.fieldset
        .class('fields')
        .attr('disabled', app.saving ? '' : undefined)
        .children(...fields),
      app.error ? h.div.attr('role', 'alert').children(h.p.children(app.error)) : null,
      submit && run
        ? h.div.class('actions formfoot').children(btn(h, 'Cancel', close), btn(h, submit, run, true, disabled))
        : null,
    )
}
export function pending(h: H, res: { error?: string }) {
  return res.error
    ? h.div
        .class('blank')
        .attr('role', 'alert')
        .children(
          res.error,
          btn(h, 'Retry', () => refresh()),
        )
    : h.p.class('empty').attr('role', 'status').children('Loading…')
}
export function fresh(h: H, res: { freshness?: DataFreshness }) {
  const f = res.freshness
  return f && ['stale', 'recent'].includes(f.freshness)
    ? h.small
        .class('warning')
        .children('Cached data', f.timestamp ? ' · ' + new Date(f.timestamp).toLocaleString() : '')
    : null
}
export function pager(h: H, res: Partial<PaginatedResult<unknown>>) {
  const total = res.totalPages || Math.ceil((res.totalCount ?? 0) / (res.pageSize || 20))
  return total > 1 || res.hasNext || app.page > 1
    ? h.div.class('tools pagination').children(
        btn(h, 'Previous', () => setPage(app.page - 1), false, app.page <= 1),
        ...Array.from(
          { length: Math.min(total, 7) },
          (_, i) => i + Math.max(1, Math.min(app.page - 3, total - 6)),
        ).map((n) => btn(h, String(n), () => setPage(n), app.page === n)),
        btn(h, 'Next', () => setPage(app.page + 1), false, !(res.hasNext ?? app.page < total)),
      )
    : null
}
export function listing(h: H, what: string, body: Cell, ...tools: Cell[]) {
  return h.section.class('panel listing').children(
    h.div.class('listhead').children(
      what ? filter(h, what) : null,
      h.div.class('tools').children(
        ...tools,
        iconButton(
          h,
          'Refresh',
          act(() => refresh()),
          RefreshCw,
        ),
      ),
    ),
    body,
  )
}
export function pages() {
  return { page: app.page, pageSize: 20, search: app.search.trim() }
}
