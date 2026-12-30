import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { EnvironmentForm } from './EnvironmentForm';
import { useEnvironment, useRegisterEnvironment, useUpdateEnvironment } from '../hooks/useEnvironments';

const authMocks = vi.hoisted(() => ({ hasRole: vi.fn() }));

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ hasRole: authMocks.hasRole }),
}));

vi.mock('../hooks/useEnvironments', () => ({
  useRegisterEnvironment: vi.fn(() => ({ reset: vi.fn(), mutateAsync: vi.fn(), isPending: false })),
  useUpdateEnvironment: vi.fn(() => ({ reset: vi.fn(), mutateAsync: vi.fn(), isPending: false })),
  useEnvironment: vi.fn(() => ({ data: undefined })),
}));

describe('EnvironmentForm', () => {
  const defaultProps = {
    opened: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.hasRole.mockImplementation((role: string) => role === 'Administrator');
  });

  it('renders create form when no environment provided', () => {
    renderWithProviders(<EnvironmentForm {...defaultProps} />);
    expect(screen.getByText('Register Environment')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('production-us-east')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('nats://localhost:4222')).toBeInTheDocument();
  });

  it('renders edit form when environment is provided', () => {
    const env = {
      id: 'env-1',
      name: 'Production',
      description: 'Prod cluster',
      serverUrl: 'nats://prod:4222',
      connectionStatus: 'Available' as const,
      isProduction: true,
      isEnabled: true,
      lastSuccessfulContact: null,
    };

    renderWithProviders(<EnvironmentForm {...defaultProps} environment={env} />);
    expect(screen.getByText('Edit Environment')).toBeInTheDocument();
  });

  it('renders monitoring fields', () => {
    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    expect(screen.getByLabelText('Monitoring URL')).toBeInTheDocument();
    expect(screen.getByLabelText('Polling Interval (seconds)')).toBeInTheDocument();
  });

  it('submits monitoring settings when editing an environment', async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useUpdateEnvironment).mockReturnValue({
      reset: vi.fn(), mutateAsync: update,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateEnvironment>);
    vi.mocked(useEnvironment).mockReturnValue({
      data: {
        id: 'env-1',
        name: 'Production',
        description: 'Prod cluster',
        serverUrl: 'nats://prod:4222',
        credentialType: 'None',
        isEnabled: true,
        isProduction: true,
        connectionStatus: 'Available',
        lastSuccessfulContact: null,
        createdAt: '2026-05-01T00:00:00Z',
        updatedAt: '2026-05-01T00:00:00Z',
        monitoringUrl: 'http://localhost:8222',
        monitoringPollingIntervalSeconds: 30,
        canManageAdminSettings: true,
      },
    } as unknown as ReturnType<typeof useEnvironment>);

    renderWithProviders(
      <EnvironmentForm
        {...defaultProps}
        environment={{
          id: 'env-1',
          name: 'Production',
          description: 'Prod cluster',
          connectionStatus: 'Available',
          isProduction: true,
          isEnabled: true,
          lastSuccessfulContact: null,
        }}
      />,
    );

    const monitoringUrlInput = await screen.findByDisplayValue('http://localhost:8222');
    const pollingIntervalInput = screen.getByLabelText('Polling Interval (seconds)');

    const monitoringUrl = 'https://monitoring.example.com:8222/'.padEnd(500, 'a');
    await user.clear(monitoringUrlInput);
    await user.paste(monitoringUrl);
    await user.clear(pollingIntervalInput);
    await user.type(pollingIntervalInput, '15');
    await user.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(expect.objectContaining({
        id: 'env-1',
        monitoringUrl,
        monitoringPollingIntervalSeconds: 15,
      }));
    });
  });

  it('submits monitoring settings when registering an environment', async () => {
    const user = userEvent.setup();
    const register = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRegisterEnvironment).mockReturnValue({
      reset: vi.fn(), mutateAsync: register,
      isPending: false,
    } as unknown as ReturnType<typeof useRegisterEnvironment>);

    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    const monitoringUrl = 'http://localhost:8222/'.padEnd(500, 'a');
    await user.type(screen.getByPlaceholderText('production-us-east'), 'Local');
    await user.click(screen.getByPlaceholderText('nats://localhost:4222'));
    await user.paste('nats://localhost:4222');
    await user.click(screen.getByLabelText('Monitoring URL'));
    await user.paste(monitoringUrl);
    await user.type(screen.getByLabelText('Polling Interval (seconds)'), '15');
    await user.click(screen.getByRole('button', { name: 'Register' }));

    await waitFor(() => {
      expect(register).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Local',
        serverUrl: 'nats://localhost:4222',
        monitoringUrl,
        monitoringPollingIntervalSeconds: 15,
      }));
    });
  });

  it('prevents an operator from registering a production environment', () => {
    authMocks.hasRole.mockImplementation((role: string) => role === 'Operator');

    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    expect(screen.getByLabelText(/Production environment/)).toBeDisabled();
    expect(screen.getByText('Only administrators can change production status')).toBeVisible();
  });

  it('disables the monitoring URL when a non-administrator registers an environment', () => {
    authMocks.hasRole.mockImplementation((role: string) => role === 'Operator');

    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    expect(screen.getByLabelText('Monitoring URL')).toBeDisabled();
    expect(screen.getByText('Only administrators can set the monitoring URL')).toBeInTheDocument();
  });

  it('preserves protected settings when an operator renames a production environment', async () => {
    authMocks.hasRole.mockImplementation((role: string) => role === 'Operator');
    const user = userEvent.setup();
    const env = {
      id: 'env-1', name: 'Production', description: '', serverUrl: 'nats://prod:4222',
      credentialType: 'None', connectionStatus: 'Available', isEnabled: true,
      isProduction: true, lastSuccessfulContact: null, canManageAdminSettings: false,
      monitoringUrl: 'http://prod:8222', monitoringPollingIntervalSeconds: 30,
    } as const;
    vi.mocked(useEnvironment).mockReturnValue({ data: env } as unknown as ReturnType<typeof useEnvironment>);
    const update = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useUpdateEnvironment).mockReturnValue({
      reset: vi.fn(), mutateAsync: update, isPending: false,
    } as unknown as ReturnType<typeof useUpdateEnvironment>);

    renderWithProviders(<EnvironmentForm {...defaultProps} environment={env} />);

    const production = screen.getByLabelText(/Production environment/);
    expect(production).toBeDisabled();
    expect(production).toBeChecked();
    expect(screen.getByDisplayValue('http://prod:8222')).toBeDisabled();
    await user.type(screen.getByDisplayValue('Production'), ' renamed');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Production renamed', isProduction: true,
      monitoringUrl: 'http://prod:8222', monitoringPollingIntervalSeconds: 30,
    }));
  });

  it('explains lost scoped admin permission and lets the user retry without losing other changes', async () => {
    authMocks.hasRole.mockReturnValue(false);
    const user = userEvent.setup();
    const env = {
      id: 'env-1', name: 'Local', description: '', serverUrl: 'nats://localhost:4222',
      credentialType: 'None', connectionStatus: 'Available', isEnabled: true,
      isProduction: false, lastSuccessfulContact: null, canManageAdminSettings: true,
    } as const;
    vi.mocked(useEnvironment).mockReturnValue({ data: env } as unknown as ReturnType<typeof useEnvironment>);
    const update = vi.fn()
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 403 } })
      .mockResolvedValueOnce(undefined);
    vi.mocked(useUpdateEnvironment).mockReturnValue({
      reset: vi.fn(), mutateAsync: update, isPending: false,
    } as unknown as ReturnType<typeof useUpdateEnvironment>);

    renderWithProviders(<EnvironmentForm {...defaultProps} environment={env} />);
    const production = screen.getByLabelText(/Production environment/);
    expect(production).toBeEnabled();
    const save = screen.getByRole('button', { name: 'Update' });
    await user.type(await screen.findByDisplayValue('Local'), ' renamed');
    await user.click(production);
    await user.click(save);

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ isProduction: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/administrator.*production/i);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
    await user.click(production);
    await user.click(save);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Local renamed', isProduction: false }));
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it('validates monitoring URL input', async () => {
    const user = userEvent.setup();
    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    await user.type(screen.getByPlaceholderText('production-us-east'), 'Local');
    await user.type(screen.getByPlaceholderText('nats://localhost:4222'), 'nats://localhost:4222');
    await user.type(screen.getByLabelText('Monitoring URL'), 'nats://localhost:8222');
    await user.click(screen.getByRole('button', { name: 'Register' }));

    expect(await screen.findByText('Monitoring URL must use http:// or https://')).toBeInTheDocument();
    expect(screen.getByText('5–300 seconds')).toBeInTheDocument();
  });

  it('validates NATS server URL input before submitting', async () => {
    const user = userEvent.setup();
    const register = vi.fn();
    vi.mocked(useRegisterEnvironment).mockReturnValue({
      reset: vi.fn(), mutateAsync: register,
      isPending: false,
    } as unknown as ReturnType<typeof useRegisterEnvironment>);

    renderWithProviders(<EnvironmentForm {...defaultProps} />);

    await user.type(screen.getByPlaceholderText('production-us-east'), 'Local');
    await user.type(screen.getByPlaceholderText('nats://localhost:4222'), 'tcp://localhost:60933');
    await user.click(screen.getByRole('button', { name: 'Register' }));

    expect(await screen.findByText('Server URL must use nats://, tls://, ws://, or wss://. Use nats:// for standard TCP NATS endpoints.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('nats://localhost:4222')).toHaveFocus();
    expect(register).not.toHaveBeenCalled();
  });

  it('does not render when opened is false', () => {
    renderWithProviders(<EnvironmentForm {...defaultProps} opened={false} />);
    expect(screen.queryByText('Register Environment')).not.toBeInTheDocument();
  });
});
