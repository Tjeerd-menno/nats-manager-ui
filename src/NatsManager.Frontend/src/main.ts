import '@fontsource-variable/inter'
import './night.theme'
import './style.css'
import './extension.css'
import './app.css'
import { BrowserHost, Html } from 'effect/ui/html'
import { Subscription } from 'effect/ui'
import { Effect, Layer, Queue, Schema as S, Stream } from 'effect'
import { apiClient } from './api/client'
import { app, changes, close, go, Msg, redraw, reset, selection, type Action, type Page } from './model'
import { btn } from './controls'
import { completeOidc, configure, login } from './features/auth/LoginPage'
import type { AuthUser } from './features/auth/types'

const onLogin = /^\/login\/*$/i.test(location.pathname)
let layout: Page | undefined
let failure = ''
const shell = () => import('./shared/AppLayout')
function preload() {
  void shell().catch(() => {})
}
function start() {
  if (onLogin) {
    configure()
    document.addEventListener('input', preload, { once: true })
    for (const name of ['focusin', 'pointerover'])
      document.addEventListener(name, (e) => {
        if ((e.target as Element).closest('#oidc')) preload()
      })
    return
  }
  if (location.pathname === '/') history.replaceState(null, '', '/dashboard')
  selection()
  void shell().then(
    (module) => {
      layout = module.layout
      redraw()
    },
    () => {
      failure = 'Could not load the workspace.'
      redraw()
    },
  )
  const redirect = () =>
    location.replace('/login?returnUrl=' + encodeURIComponent(location.pathname + location.search + location.hash))
  void apiClient.get<AuthUser>('/auth/me').then(
    ({ data }) => {
      if (!data) return redirect()
      app.user = data
      completeOidc()
      redraw()
    },
    (error) => {
      if (error.response?.status === 401) return redirect()
      failure = 'Could not verify your session'
      redraw()
    },
  )
}

document.documentElement.dataset.mode = localStorage.getItem('night-mode') === 'light' ? 'light' : 'dark'
window.addEventListener('popstate', () => {
  reset()
  selection()
  redraw()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
document.addEventListener('click', (event) => {
  const target = event.target as Element
  const anchor =
    target.closest('a') ??
    (!target.closest('button,input,select,textarea,details,label,[role=menuitem]')
      ? target.closest('tr')?.querySelector<HTMLAnchorElement>('td:first-child a.link')
      : null)
  if (
    anchor &&
    !anchor.target &&
    !anchor.hasAttribute('download') &&
    anchor.origin === location.origin &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.button &&
    !anchor.pathname.startsWith('/api/')
  ) {
    event.preventDefault()
    go(anchor.pathname + anchor.search + anchor.hash)
  }
  if (app.selector && !target.closest('.env')) {
    app.selector = false
    redraw()
  }
  if (app.menu && !target.closest('.rowmenu')) {
    app.menu = ''
    redraw()
  }
})
document.addEventListener(
  'cancel',
  (e) => {
    if (e.target instanceof HTMLDialogElement) {
      e.preventDefault()
      if (!app.saving) {
        close()
        redraw()
      }
    }
  },
  true,
)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (app.dialog) {
      e.preventDefault()
      if (app.saving) return
      close()
    }
    app.menu = ''
    app.selector = app.nav = false
    redraw()
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && app.user && !app.dialog) {
    e.preventDefault()
    document.getElementById('bookmarks')?.click()
  }
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.isComposing && !e.defaultPrevented) {
    if (app.dialog === 'Search bookmarks') {
      e.preventDefault()
      document.querySelector<HTMLButtonElement>('.hits [role=option]:not([disabled])')?.click()
      return
    }
    if (e.target.placeholder === 'Type a subject and press Enter') {
      e.preventDefault()
      return
    }
    const button = e.target
      .closest('dialog,.login')
      ?.querySelector<HTMLButtonElement>('.formfoot button:last-child,.login button.btn')
    if (button && !button.disabled) {
      e.preventDefault()
      button.click()
    }
  }
})
new MutationObserver(() => {
  if (location.hash === '#consumers') {
    const list = document.getElementById('consumers')
    if (list && !list.dataset.scrolled) {
      list.dataset.scrolled = 'true'
      list.scrollIntoView()
    }
  }
  const modal = document.querySelector<HTMLDialogElement>('dialog:not([open])')
  if (modal) {
    modal.showModal()
    modal.querySelector<HTMLElement>('input:not([disabled]),textarea')?.focus()
  }
}).observe(document.getElementById('root')!, { subtree: true, childList: true })
const App = Html.component({ name: 'NatsManager', model: S.Struct({ revision: S.Number }), message: Msg }).make({
  init: () => ({ revision: 0 }),
  subscriptions: () => [
    Subscription.make(
      'workspace',
      Stream.callback<Action>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const notify = () => Queue.offerUnsafe(queue, Msg.Redraw())
            changes.addEventListener('change', notify)
            start()
            return notify
          }),
          (notify) => Effect.sync(() => changes.removeEventListener('change', notify)),
        ),
      ),
    ),
  ],
  update: {
    Run: ({ model }, { run }) => {
      run()
      return { revision: model.revision + 1 }
    },
    Redraw: ({ model }) => ({ revision: model.revision + 1 }),
  },
  view: (h) =>
    h.div.children(
      onLogin
        ? login(h)
        : failure
          ? h.main.class('blank').children(
              failure,
              btn(h, failure.startsWith('Could not verify') ? 'Retry' : 'Try again', () => location.reload()),
            )
          : app.user && layout
            ? layout(h)
            : h.main.class('empty').children('Opening NATS Manager…'),
    ),
})
export const host = BrowserHost.mount(App, {}, document.getElementById('root')!).pipe(Layer.launch, Effect.runFork)
