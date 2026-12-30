import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test-utils';
import ServicesPage from './ServicesPage';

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

  it('renders service list with data', () => {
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
          stats: { numRequests: 100, numErrors: 3, processingTime: '00:00:10', started: '2026-01-01T00:00:00Z' },
        },
      ],
      isLoading: false,
    } as unknown as ReturnType<typeof useServices>);

    renderWithProviders(<ServicesPage />);
    expect(screen.getByText('auth-service')).toBeInTheDocument();
    expect(screen.getByText('1.0.0')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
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

  it('renders service detail when stats are unavailable', () => {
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
    expect(screen.getAllByText('—')).toHaveLength(2);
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

    await user.click(screen.getByRole('button', { name: 'Test Request' }));

    const subjectInput = await screen.findByRole('textbox', { name: /subject/i });
    await user.type(subjectInput, 'invalid subject');

    expect(await screen.findByText('Subject must not contain whitespace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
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
