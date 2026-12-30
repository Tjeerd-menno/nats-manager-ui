import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test-utils';
import ServicesPage from './ServicesPage';
import { useCanOperate } from '../../shared/useCanOperate';

vi.mock('../../shared/useCanOperate', () => ({ useCanOperate: vi.fn(() => true) }));

vi.mock('../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'Europe West (PROD)' }));

vi.mock('./hooks/useServices', () => ({
  useServices: vi.fn(),
  useService: vi.fn(() => ({ data: undefined, isLoading: false })),
  useTestService: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useParams: vi.fn(() => ({})),
    useNavigate: vi.fn(() => vi.fn()),
  };
});

import { useServices, useService, useTestService } from './hooks/useServices';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { useParams } from 'react-router-dom';
const mockUseServices = vi.mocked(useServices);
const mockUseService = vi.mocked(useService);
const mockUseTestService = vi.mocked(useTestService);
const mockUseEnvironmentContext = vi.mocked(useEnvironmentContext);
const mockUseParams = vi.mocked(useParams);

describe('ServicesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseParams.mockReset();
  });

  it('shows loading state', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseServices.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useServices>);

    const { container } = renderWithProviders(<ServicesPage />);
    expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument();
  });

  it('groups service requests and errors using the current locale', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseServices.mockReturnValue({
      data: [
        {
          id: 'svc-1',
          name: 'auth-service',
          version: '1.0.0',
          description: 'Auth',
          endpoints: [{ name: 'login', subject: 'auth.login' }],
          stats: { numRequests: 82_000, numErrors: 12_345, processingTime: '00:00:10', started: '2026-01-01T00:00:00Z' },
        },
      ],
      isLoading: false,
    } as unknown as ReturnType<typeof useServices>);

    renderWithProviders(<ServicesPage />);
    expect(screen.getByText('auth-service')).toBeInTheDocument();
    expect(screen.getByText('1.0.0')).toBeInTheDocument();
    expect(screen.getByText((82_000).toLocaleString(), { normalizer: text => text })).toBeVisible();
    expect(screen.getByText((12_345).toLocaleString(), { normalizer: text => text })).toBeVisible();
  });

  it('keeps instance IDs beside their own version and counts on phones', () => {
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 68em)',
    }));
    try {
      mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
      const service = { name: 'orders', version: '1.2.0', endpoints: [] };
      mockUseServices.mockReturnValue({
        data: [
          { ...service, id: 'east', stats: { numRequests: 8_200, numErrors: 0 } },
          { ...service, id: 'west', stats: null },
        ],
      } as unknown as ReturnType<typeof useServices>);
      renderWithProviders(<ServicesPage />);
      const east = screen.getByRole('cell', { name: /east/ });
      expect(east).toHaveTextContent('Version 1.2.0');
      expect(east.textContent).toContain(`Requests ${(8_200).toLocaleString()} · Errors ${(0).toLocaleString()}`);
      expect(screen.getByRole('cell', { name: /west/ })).toHaveTextContent(/Requests —.*Errors —/);
      expect(screen.getByRole('button', { name: 'Open orders instance west' })).toBeVisible();
    } finally {
      match.mockRestore();
    }
  });

  it('renders services whose stats are unavailable', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseServices.mockReturnValue({
      data: [
        { id: 'svc-1', name: 'auth-service', version: '1.0.0', description: 'Auth', endpoints: [], stats: null },
      ],
      isLoading: false,
    } as unknown as ReturnType<typeof useServices>);

    renderWithProviders(<ServicesPage />);

    expect(screen.getByText('auth-service')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('shows the instance id of each instance of a service', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    const instance = { name: 'auth-service', version: '1.0.0', description: 'Auth', endpoints: [], stats: null };
    mockUseServices.mockReturnValue({
      data: [{ ...instance, id: 'instance-a' }, { ...instance, id: 'instance-b' }],
      isLoading: false,
    } as unknown as ReturnType<typeof useServices>);

    renderWithProviders(<ServicesPage />);

    expect(screen.getByRole('columnheader', { name: 'Instance' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /auth-service.*instance-a/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /auth-service.*instance-b/ })).toBeInTheDocument();
  });

  it('groups request counts and preserves zero errors in service details', () => {
    mockUseParams.mockReturnValueOnce({ serviceName: 'orders' });
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
    mockUseService.mockReturnValueOnce({
      data: { id: 'west', name: 'orders', version: '1.2.0', endpoints: [], stats: { numRequests: 8_200, numErrors: 0 } },
    } as unknown as ReturnType<typeof useService>);

    renderWithProviders(<ServicesPage />);
    expect(screen.getByText((8_200).toLocaleString(), { normalizer: text => text })).toBeVisible();
    expect(screen.getByText((0).toLocaleString())).toBeVisible();
  });

  it('shows read-only service detail without stats or live requests', () => {
    vi.mocked(useCanOperate).mockReturnValueOnce(false);
    mockUseParams.mockReturnValueOnce({ serviceName: 'test-svc' });
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseService.mockReturnValueOnce({
      data: { id: 'svc-1', name: 'test-svc', version: '1.0.0', description: 'A test service', endpoints: [], stats: null },
      isLoading: false,
    } as unknown as ReturnType<typeof useService>);

    renderWithProviders(<ServicesPage />);

    expect(screen.getByRole('heading', { name: 'test-svc' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Live service request' })).not.toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('links back to available services for a missing instance', () => {
    mockUseParams.mockReturnValue({ serviceName: 'orders' });
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
    mockUseService.mockReturnValue({ data: null } as unknown as ReturnType<typeof useService>);
    renderWithProviders(<ServicesPage />, { route: '/services/orders?instance=node1' });
    expect(screen.getByRole('alert')).toHaveTextContent('Service instance not found');
    expect(screen.getByRole('link', { name: 'View available services' })).toHaveAttribute('href', '/services');
  });

  it('preserves the requested instance and reports an unavailable service separately from a missing one', () => {
    mockUseParams.mockReturnValue({ serviceName: 'test-svc' });
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() });
    mockUseService.mockReturnValue({ error: new Error('Unavailable') } as ReturnType<typeof useService>);
    renderWithProviders(<ServicesPage />, { route: '/services/test-svc?instance=svc-2' });
    expect(mockUseService).toHaveBeenCalledWith('env-1', 'test-svc', 'svc-2');
    expect(screen.getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/services');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(screen.queryByText(/not found/i)).not.toBeInTheDocument();
  });

  it('blocks test request when subject is invalid', async () => {
    const user = userEvent.setup();
    mockUseParams.mockReturnValue({ serviceName: 'test-svc' });
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseService.mockReturnValue({
      data: {
        name: 'test-svc',
        version: '1.0.0',
        description: 'A test service',
        endpoints: [{ name: 'ping', subject: 'test.ping', queueGroup: null }],
        stats: null,
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useService>);
    const mutate = vi.fn();
    mockUseTestService.mockReturnValue({
      mutate,
      isPending: false,
    } as unknown as ReturnType<typeof useTestService>);

    renderWithProviders(<ServicesPage />);

    await user.click(screen.getByRole('button', { name: 'Live service request' }));

    const subjectInput = await screen.findByRole('textbox', { name: /subject/i });
    await user.click(screen.getByRole('button', { name: 'test.ping' }));
    expect(subjectInput).toHaveValue('test.ping');
    expect(screen.getByRole('button', { name: 'Send live request' }))
      .toHaveAccessibleDescription(/test.ping in Europe West \(PROD\).*Any instance.*change data/);
    expect(mutate).not.toHaveBeenCalled();
    await user.clear(subjectInput);
    await user.type(subjectInput, 'invalid subject');

    expect(await screen.findByText('Subject must not contain whitespace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send live request' })).toBeDisabled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('shows select environment message when no env selected', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: null,
      selectEnvironment: vi.fn(),
    });
    mockUseServices.mockReturnValue({
      data: undefined,
      isLoading: false,
    } as unknown as ReturnType<typeof useServices>);

    renderWithProviders(<ServicesPage />);
    expect(screen.getByText('Select an environment to view services.')).toBeInTheDocument();
  });
});
