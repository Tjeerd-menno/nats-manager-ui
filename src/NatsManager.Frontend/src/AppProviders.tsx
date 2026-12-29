import { useMatch } from 'react-router-dom'
import { AuthProvider } from './features/auth/AuthProvider'
import { EnvironmentProvider } from './features/environments/EnvironmentProvider'
import { ErrorBoundary } from './shared/ErrorBoundary'
import App from './App'

export function AppProviders() {
  const skipCurrentUserBootstrap = useMatch('/login') !== null
  const authProviderKey = skipCurrentUserBootstrap ? 'public' : 'protected'

  return (
    <ErrorBoundary>
      <AuthProvider
        key={authProviderKey}
        skipCurrentUserBootstrap={skipCurrentUserBootstrap}
      >
        <EnvironmentProvider>
          <App />
        </EnvironmentProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}
