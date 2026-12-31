import { lazy } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test-utils';
import { ROLES } from '../features/auth/roles';
import { useAuth } from '../features/auth/useAuth';
import { useEnvironmentContext } from '../features/environments/EnvironmentContext';
import { AppLayout } from './AppLayout';

const mockSetColorScheme = vi.fn();
const mockUseComputedColorScheme = vi.fn(() => 'light' as 'light' | 'dark');

vi.mock('@mantine/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mantine/core')>();
  return {
    ...actual,
    useMantineColorScheme: vi.fn(() => ({
      setColorScheme: mockSetColorScheme,
      colorScheme: 'auto' as const,
      toggleColorScheme: vi.fn(),
    })),
    useComputedColorScheme: () => mockUseComputedColorScheme(),
  };
});

vi.mock('../features/auth/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { displayName: 'Test User' },
    logout: vi.fn(),
    hasRole: vi.fn(() => false),
    isAuthenticated: true,
    isLoading: false,
  })),
}));

vi.mock('../features/environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: null,
    selectEnvironment: vi.fn(),
  })),
}));

vi.mock('./useEnvironmentLabel', () => ({
  useEnvironmentLabel: (id: string | null) => id === 'west' ? 'West (Production)' : id,
}));

vi.mock('../features/environments/ResourceOutlet', async () => ({
  ResourceOutlet: (await import('react-router-dom')).Outlet,
}));

vi.mock('../features/environments/components/EnvironmentSelector', () => ({
  EnvironmentSelector: () => null,
}));

vi.mock('../features/search/SearchPage', () => ({
  BookmarkSearch: () => null,
}));

const monitoringLoaded = vi.fn();
vi.mock('../features/monitoring/MonitoringPage', () => {
  monitoringLoaded();
  return { default: () => null };
});

const LazyPage = lazy(async () => ({ default: () => <div>Page ready</div> }));

it('collapses the sidebar when enlarged text leaves less than 48rem for the workspace', () => {
  const root = document.documentElement;
  const fontSize = root.style.fontSize;
  root.style.fontSize = '32px';
  vi.stubGlobal('ResizeObserver', class {
    readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) { this.callback = callback; }
    observe(target: Element) {
      this.callback([{ target, contentRect: { width: 768 } } as ResizeObserverEntry], this);
    }
    unobserve() {}
    disconnect() {}
  });
  try {
    renderWithProviders(<AppLayout />);
    expect(screen.getByRole('navigation')).toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Toggle navigation' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('main')).not.toHaveAttribute('inert');
  } finally {
    root.style.fontSize = fontSize;
    vi.unstubAllGlobals();
  }
});

it('offers a keyboard shortcut to main content before the header controls', async () => {
  const user = userEvent.setup();
  renderWithProviders(<AppLayout />);
  await user.tab();
  const skip = screen.getByRole('link', { name: 'Skip to main content' });
  expect(skip).toHaveFocus();
  expect(skip).toHaveAttribute('href', '#' + screen.getByRole('main').id);
  expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
});

it('keeps navigation available while the requested page loads', async () => {
  renderWithProviders(
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<LazyPage />} />
      </Route>
    </Routes>,
  );

  expect(screen.getByText('Loading…')).toBeVisible();
  expect(screen.getByText('Dashboard')).toBeVisible();
  expect(await screen.findByText('Page ready')).toBeVisible();
  expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
});

it('resets scroll and focuses a loaded destination without overriding Back restoration', async () => {
  const user = userEvent.setup();
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const Detail = lazy(async () => ({ default: function Detail() {
    const navigate = useNavigate();
    return <><h1>billing</h1><button onClick={() => navigate(-1)}>Back</button></>;
  } }));
  vi.stubGlobal('scrollY', 178);
  try {
    renderWithProviders(
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Link to="/billing">Show billing</Link>} />
          <Route path="/billing" element={<Detail />} />
        </Route>
      </Routes>,
    );
    await user.click(screen.getByText('Show billing'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'billing' })).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith(0, 0);
    await user.click(screen.getByText('Back'));
    expect(screen.getByText('Show billing')).toBeVisible();
    expect(scroll).toHaveBeenCalledOnce();
  } finally {
    scroll.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('exposes cluster and admin destinations as keyboard links with one active page', () => {
  vi.mocked(useAuth).mockReturnValueOnce({ ...vi.mocked(useAuth).getMockImplementation()!(), hasRole: () => true });
  vi.mocked(useEnvironmentContext).mockReturnValueOnce({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
  renderWithProviders(<AppLayout />, { route: '/environments/west/monitoring/cluster' });
  expect(screen.getByRole('link', { name: 'Cluster Observability' })).toHaveAttribute('href', '/environments/west/monitoring/cluster');
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Cluster Observability');
  expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/users');
  expect(screen.getByRole('link', { name: 'Environments' })).not.toHaveAttribute('data-active');
});

it.each([
  ['/jetstream/streams', 'JetStream · West (Production)'],
  ['/jetstream/streams/ORDERS', 'ORDERS · Stream · West (Production)'],
  ['/jetstream/streams/ORDERS/consumers/billing', 'billing in ORDERS · Consumer · West (Production)'],
  ['/kv/buckets/config/keys/tax%20rate', 'config/tax rate · Key-Value · West (Production)'],
  ['/environments', 'Environments'],
  ['/environments/staging/monitoring/cluster', 'Cluster observability · staging'],
  ['/environments/staging', 'Environment · staging'],
  ['/environments/west/relationships?resourceId=ORDERS', 'ORDERS · Relationship map · West (Production)'],
  ['/audit', 'Audit Log · West (Production)'],
  ['/audit?scope=all', 'Audit Log · All environments and global events'],
  ['/services/orders?instance=east', 'orders · east · Services · West (Production)'],
  ['/admin/users', 'Users'],
])('identifies the active page and its actual scope in the title for %s', (route, title) => {
  vi.mocked(useEnvironmentContext).mockReturnValueOnce({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
  renderWithProviders(<AppLayout />, { route });
  expect(document.title).toBe(title + ' · NATS Manager');
});

it('shows only Audit Log under Administration for auditors', () => {
  vi.mocked(useAuth).mockReturnValueOnce({ ...vi.mocked(useAuth).getMockImplementation()!(), hasRole: role => role === 'Auditor' });
  renderWithProviders(<AppLayout />, { route: '/audit' });
  expect(document.title).toBe('Audit Log · All environments and global events · NATS Manager');
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Audit Log');
  expect(screen.queryByRole('link', { name: 'Users' })).toBeNull();
});

it.each([
  [ROLES.Administrator, true, true],
  [ROLES.Auditor, true, false],
  [ROLES.Operator, false, false],
  [ROLES.ReadOnly, false, false],
])('limits Administration links for %s (Audit Log: %s, Users: %s)', (role, seesAudit, seesUsers) => {
  vi.mocked(useAuth).mockReturnValueOnce({ ...vi.mocked(useAuth).getMockImplementation()!(), hasRole: r => r === role });
  renderWithProviders(<AppLayout />);
  expect(screen.queryByRole('link', { name: 'Audit Log' }) !== null).toBe(seesAudit);
  expect(screen.queryByRole('link', { name: 'Users' }) !== null).toBe(seesUsers);
});

it('defers Monitoring downloads until a primary mouse press', async () => {
  const user = userEvent.setup();
  renderWithProviders(<AppLayout />);
  const link = screen.getByRole('link', { name: 'Monitoring' });
  await user.hover(link);
  await user.unhover(link);
  link.focus();
  expect(link).toHaveFocus();
  await user.tab();
  fireEvent.pointerDown(link, { pointerType: 'touch', button: 0 });
  fireEvent.pointerDown(link, { pointerType: 'mouse', button: 2 });
  await vi.dynamicImportSettled();
  expect(monitoringLoaded).not.toHaveBeenCalled();

  await user.pointer({ target: link, keys: '[MouseLeft>]' });
  await vi.dynamicImportSettled();
  expect(monitoringLoaded).toHaveBeenCalledOnce();
});

it('opens Monitoring with Enter without requiring pointer interaction', async () => {
  const user = userEvent.setup();
  renderWithProviders(<AppLayout />);
  const link = screen.getByRole('link', { name: 'Monitoring' });
  link.focus();
  await user.keyboard('{Enter}');
  expect(link).toHaveAttribute('aria-current', 'page');
});

it.each([false, true])('handles mobile focus and transitions with reduced motion = %s', async reducedMotion => {
  const matchMedia = window.matchMedia;
  const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    ...matchMedia(query),
    matches: query === '(max-width: 47.99em)' || (reducedMotion && query === '(prefers-reduced-motion: reduce)'),
  }));
  try {
    const user = userEvent.setup();
    renderWithProviders(<AppLayout />);
    const navbar = screen.getByRole('navigation');
    const toggle = screen.getByLabelText('Toggle navigation');
    await waitFor(() => expect(navbar).toHaveAttribute('inert'));
    if (reducedMotion) {
      expect(toggle).toHaveStyle('--burger-transition-duration: 0ms');
      expect(navbar.parentElement).toHaveStyle('--app-shell-transition-duration: 0ms');
    }
    await user.click(toggle);
    expect(navbar).not.toHaveAttribute('inert');
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(navbar).toHaveAttribute('inert');
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Logout' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(navbar).toHaveAttribute('inert');
    expect(toggle).toHaveFocus();
  } finally {
    media.mockRestore();
  }
});

describe('AppLayout color scheme toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows moon icon and calls setColorScheme("dark") when current scheme is light', async () => {
    mockUseComputedColorScheme.mockReturnValue('light');
    const user = userEvent.setup();

    renderWithProviders(<AppLayout />);

    expect(screen.getByTestId('icon-moon')).toBeInTheDocument();
    expect(screen.queryByTestId('icon-sun')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /toggle color scheme/i }));

    expect(mockSetColorScheme).toHaveBeenCalledOnce();
    expect(mockSetColorScheme).toHaveBeenCalledWith('dark');
  });

  it('shows sun icon and calls setColorScheme("light") when current scheme is dark', async () => {
    mockUseComputedColorScheme.mockReturnValue('dark');
    const user = userEvent.setup();

    renderWithProviders(<AppLayout />);

    expect(screen.getByTestId('icon-sun')).toBeInTheDocument();
    expect(screen.queryByTestId('icon-moon')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /toggle color scheme/i }));

    expect(mockSetColorScheme).toHaveBeenCalledOnce();
    expect(mockSetColorScheme).toHaveBeenCalledWith('light');
  });
});
