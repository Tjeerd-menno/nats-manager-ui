import { apiClient, getAntiforgeryToken } from '../../api/client'
import { app, d, redraw, save, selectionKey, type H } from '../../model'
import { btn, field } from '../../controls'
import type { AuthConfig } from './types'

const channel = new BroadcastChannel('nats-admin:session')
const pending = 'nats-admin:oidcLoginPending'
function clearSelection() {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(selectionKey)) sessionStorage.removeItem(key)
}
channel.onmessage = ({ data }) => {
  if (data === '/login' || data === '/dashboard') {
    clearSelection()
    location.replace(data)
  }
}
export function completeOidc() {
  if (sessionStorage.getItem(pending)) {
    sessionStorage.removeItem(pending)
    if (app.user?.authProvider === 'oidc') channel.postMessage('/dashboard')
  }
}
export function loginDestination(search: string) {
  const path = new URLSearchParams(search).get('returnUrl')
  if (!path || !/^\/[a-z]/i.test(path) || path.includes('\\')) return '/dashboard'
  const target = new URL(path, location.origin)
  return /^\/(dashboard|environments|monitoring|jetstream|kv|objectstore|services|core-nats|audit|admin)(\/|$)/.test(
    target.pathname,
  )
    ? target.pathname + target.search + target.hash
    : '/dashboard'
}
export function logout() {
  if (app.saving) return
  const oidc = app.user?.authProvider === 'oidc'
  void save(
    async () => {
      if (!oidc) await apiClient.post('/auth/logout')
    },
    '',
    () => {
      clearSelection()
      channel.postMessage('/login')
      if (!oidc) return location.replace('/login')
      const form = document.createElement('form')
      form.method = 'post'
      form.action = '/api/auth/oidc/logout?returnUrl=%2Flogin'
      const token = document.createElement('input')
      token.type = 'hidden'
      token.name = '__RequestVerificationToken'
      token.value = getAntiforgeryToken() ?? ''
      form.append(token)
      document.body.append(form)
      form.submit()
    },
  )
}
let config: AuthConfig | undefined
export function configure() {
  void apiClient.get<AuthConfig>('/auth/config').then(
    (r) => {
      config = r.data
      redraw()
    },
    () => {
      app.error = 'Could not load single sign-on options.'
      redraw()
    },
  )
}
export function brand(h: H) {
  return h.div
    .class('brand')
    .children(
      h.img.attrs({ src: '/favicon.svg', width: '32', height: '32', alt: '' }),
      h.span.children('NATS Manager'),
    )
}
export function login(h: H) {
  const target = loginDestination(location.search)
  function signIn() {
    void save(
      () => apiClient.post('/auth/login', { username: d().username ?? '', password: d().password ?? '' }),
      '',
      () => {
        clearSelection()
        channel.postMessage('/dashboard')
        location.replace(target)
      },
    )
  }
  function oidc() {
    clearSelection()
    sessionStorage.setItem(pending, 'true')
    const path = config?.oidcLoginPath || '/api/auth/oidc/login'
    if (/^\/api\/auth\/[^\\]+$/.test(path)) location.assign(path + '?returnUrl=' + encodeURIComponent(target))
  }
  return h.main
    .class('login')
    .children(
      h.section
        .class('panel')
        .children(
          brand(h),
          h.h1.children('Sign in'),
          field(h, 'username', 'Username'),
          field(h, 'password', 'Password', '', 'password'),
          app.error ? h.div.attr('role', 'alert').children(h.p.children(app.error)) : null,
          btn(h, 'Sign in', signIn, true),
          config?.oidcEnabled ? btn(h, 'Sign in with OpenID Connect', oidc).attr('id', 'oidc') : null,
        ),
    )
}
