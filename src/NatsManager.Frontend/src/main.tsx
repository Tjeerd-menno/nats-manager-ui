import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider } from '@mantine/core'
import { BrowserRouter } from 'react-router-dom'
import { theme } from './theme'
import { AppProviders } from './AppProviders'
import '@mantine/core/styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      {/* Commit the new history entry before the sidebar can change environments during lazy loading. */}
      <BrowserRouter useTransitions={false}>
        <AppProviders />
      </BrowserRouter>
    </MantineProvider>
  </StrictMode>,
)
