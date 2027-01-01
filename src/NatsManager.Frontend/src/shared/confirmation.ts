import { Trash2 } from 'lucide'
import { app, act, d, go, openDialog, save, type H } from '../model'
import { modal, field } from '../controls'
import { apiClient } from '../api/client'
import { iconButton } from '../ui'
export function confirm(kind: string, name: string, url: string, back = '', purge = false) {
  openDialog((purge ? 'Purge ' : 'Delete ') + kind, { name, url, back, purge })
}
export function remove(h: H, kind: string, name: string, url: string, label: string) {
  return iconButton(
    h,
    label,
    act(() => confirm(kind, name, url)),
    Trash2,
  )
}
export function confirmation(h: H) {
  if (!/^(Delete|Purge) /.test(app.dialog) || !d().url) return null
  const { name, url, back } = d(),
    purge = d().purge === 'true'
  const config = { headers: { 'X-Confirm': 'true' } }
  return modal(
    h,
    [
      h.p.children(
        purge ? 'Permanently remove all messages from ' : 'Permanently delete ',
        h.strong.children(name),
        '? This cannot be undone.',
      ),
      field(h, 'confirmation', 'Type ' + name + ' to confirm'),
    ],
    purge ? 'Purge' : 'Delete',
    () => {
      if (d().confirmation === name)
        void save(
          () => (purge ? apiClient.post(url + '/purge', null, config) : apiClient.delete(url, config)),
          purge ? 'Messages purged' : 'Deleted',
          () => {
            if (back) go(back)
          },
        )
    },
    d().confirmation !== name,
  )
}
