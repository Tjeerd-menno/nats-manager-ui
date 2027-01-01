import { Effect, Fiber } from 'effect'
import { apiClient } from './api/client'
import { app, selectionKey } from './model'
import { completeOidc, configure, logout } from './features/auth/LoginPage'

it('renders local and federated sign-in and keeps the local form available after a failed request', async () => {
  document.body.innerHTML = '<div id="root"></div>'
  history.replaceState(null, '', '/login?returnUrl=%2Fobjectstore%2Fbuckets')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const config = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { oidcEnabled: true } })
  const post = vi
    .spyOn(apiClient, 'post')
    .mockRejectedValue({ isAxiosError: true, response: { data: { detail: 'Invalid login' } } })
  const { host } = await import('./main')
  try {
    await vi.waitFor(() => expect(document.getElementById('oidc')).toBeTruthy())
    expect(config).toHaveBeenCalledWith('/auth/config')
    const inputs = document.querySelectorAll('input')
    expect(inputs[1].type).toBe('password')
    const password = crypto.randomUUID()
    for (const [i, value] of ['reader', password].entries()) {
      inputs[i].value = value
      inputs[i].dispatchEvent(new Event('input', { bubbles: true }))
    }
    document.querySelector('button')!.click()
    await vi.waitFor(() => expect(document.body.textContent).toContain('Invalid login'))
    expect(post).toHaveBeenCalledWith('/auth/login', { username: 'reader', password })
    config.mockRejectedValueOnce(new Error())
    configure()
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Could not load single sign-on options'),
    )
    expect(document.querySelector('button')!.disabled).toBe(false)
  } finally {
    await Effect.runPromise(Fiber.interrupt(host))
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
it('completes OIDC once and posts logout with an antiforgery field', async () => {
  const send = vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(() => {})
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  app.user = { id: 'a', username: 'a', displayName: 'A', roles: [], authProvider: 'oidc' }
  const pending = 'nats-admin:oidcLoginPending'
  sessionStorage.setItem(pending, 'true')
  sessionStorage.setItem(selectionKey, 'west')
  try {
    completeOidc()
    completeOidc()
    expect(send).toHaveBeenCalledExactlyOnceWith('/dashboard')
    expect(sessionStorage.getItem(pending)).toBeNull()
    logout()
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce())
    const form = document.querySelector('form')!
    expect(form.method).toBe('post')
    expect(form.action).toContain('/api/auth/oidc/logout')
    expect(form.elements.namedItem('__RequestVerificationToken')).toBeTruthy()
    expect(sessionStorage.getItem(selectionKey)).toBeNull()
    expect(send).toHaveBeenLastCalledWith('/login')
  } finally {
    vi.restoreAllMocks()
    app.user = null
  }
})
