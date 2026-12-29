import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider } from '@mantine/core'
import { BrowserRouter } from 'react-router-dom'
import { theme } from './theme'
import { AppProviders } from './AppProviders'
import '@mantine/core/styles.css'

const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
const styleNonce = navigation?.serverTiming?.find(metric => metric.name === 'styleNonce')?.description

// The modal scroll lock uses get-nonce independently of MantineProvider.
if (styleNonce) Object.assign(globalThis, { __webpack_nonce__: styleNonce })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider getStyleNonce={styleNonce ? () => styleNonce : undefined} theme={theme} defaultColorScheme="auto">
      {/* Commit the new history entry before the sidebar can change environments during lazy loading. */}
      <BrowserRouter useTransitions={false}>
        <AppProviders />
      </BrowserRouter>
    </MantineProvider>
  </StrictMode>,
)
