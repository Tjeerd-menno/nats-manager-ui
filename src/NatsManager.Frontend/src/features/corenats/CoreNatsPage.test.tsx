import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test-utils';
import CoreNatsPage from './CoreNatsPage';
import { useCanOperate } from '../../shared/useCanOperate';

vi.mock('../../shared/useCanOperate', () => ({ useCanOperate: vi.fn(() => true) }));
vi.mock('../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'Europe West (PROD)' }));

vi.mock('./hooks/useCoreNats', async (importOriginal) => ({
  ...await importOriginal<typeof import('./hooks/useCoreNats')>(),
  useCoreNatsStatus: vi.fn(),
  usePublishMessage: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useSubjects: vi.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
    isMonitoringAvailable: true,
  })),
}));

vi.mock('../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(),
}));

import { useCoreNatsStatus, useSubjects } from './hooks/useCoreNats';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
const mockUseCoreNatsStatus = vi.mocked(useCoreNatsStatus);
const mockUseEnvironmentContext = vi.mocked(useEnvironmentContext);

describe('CoreNatsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('shows select environment message when no env selected', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: null,
      selectEnvironment: vi.fn(),
    });
    mockUseCoreNatsStatus.mockReturnValue({
      data: undefined,
      isLoading: false,
    } as unknown as ReturnType<typeof useCoreNatsStatus>);

    renderWithProviders(<CoreNatsPage />);
    expect(screen.getByText('Select an environment to view NATS server info.')).toBeInTheDocument();
  });

  it('shows loading state', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseCoreNatsStatus.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useCoreNatsStatus>);

    const { container } = renderWithProviders(<CoreNatsPage />);
    expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument();
  });

  it('closes the live stream and discards messages when switching between loaded environments', () => {
    const source = new EventTarget();
    const close = vi.fn();
    vi.stubGlobal('EventSource', class {
      addEventListener = source.addEventListener.bind(source);
      close = close;
    });
    mockUseCoreNatsStatus.mockReturnValue({
      data: { inMsgs: 0, outMsgs: 0 },
      isLoading: false,
    } as ReturnType<typeof useCoreNatsStatus>);
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() });
    const { rerender } = renderWithProviders(<CoreNatsPage />);
    fireEvent.change(screen.getByLabelText('Subject pattern'), { target: { value: 'orders' } });
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    act(() => {
      source.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ subject: 'orders', headers: {}, payloadBase64: btoa('private order') }),
      }));
    });
    expect(screen.getByText('private order')).toBeVisible();

    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-2', selectEnvironment: vi.fn() });
    rerender(<CoreNatsPage />);

    expect(close).toHaveBeenCalledOnce();
    expect(screen.queryByText('private order')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Subject pattern')).toHaveValue('');
  });

  it('prepares a discovered subject without starting a subscription', () => {
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() });
    mockUseCoreNatsStatus.mockReturnValue({
      data: { inMsgs: 0, outMsgs: 0 }, isLoading: false,
    } as ReturnType<typeof useCoreNatsStatus>);
    vi.mocked(useSubjects).mockReturnValueOnce({
      data: [{ subject: 'orders.>', subscriptions: 3 }], isLoading: false, error: null, isMonitoringAvailable: true,
    });
    renderWithProviders(<CoreNatsPage />);
    const controls = screen.getByRole('button', { name: 'Subscribe' }).parentElement!;
    controls.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: /Use in viewer/ }));
    expect(controls.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(screen.getByLabelText('Subject pattern')).toHaveValue('orders.>');
    expect(screen.getByLabelText('Subject pattern')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeVisible();
  });

  it('distinguishes a prepared subject from the live subscription until the operator switches', () => {
    const source = new EventTarget();
    const close = vi.fn();
    const opened: string[] = [];
    vi.stubGlobal('EventSource', class {
      constructor(url: string) { opened.push(url); }
      addEventListener = source.addEventListener.bind(source);
      close = close;
    });
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
    mockUseCoreNatsStatus.mockReturnValue({ data: { inMsgs: 0, outMsgs: 0 }, isLoading: false } as ReturnType<typeof useCoreNatsStatus>);
    vi.mocked(useSubjects).mockReturnValueOnce({
      data: [{ subject: 'orders.new', subscriptions: 1 }], isLoading: false, error: null, isMonitoringAvailable: true,
    });
    renderWithProviders(<CoreNatsPage />);
    fireEvent.change(screen.getByLabelText('Subject pattern'), { target: { value: 'orders.created' } });
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    act(() => source.dispatchEvent(new Event('open')));
    fireEvent.click(screen.getByRole('button', { name: /Use in viewer/ }));

    expect(screen.getByRole('status')).toHaveTextContent('Connected to orders.created');
    expect(screen.getByLabelText('Next subject')).toHaveValue('orders.new');
    expect(screen.getByLabelText('Next subject')).toHaveAttribute('readonly');
    expect(opened).toHaveLength(1);
    expect(close).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(close).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Subject pattern')).toHaveValue('orders.new');
    expect(opened).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(opened[1]).toContain('orders.new');
    expect(screen.getByRole('status')).toHaveTextContent('Subscribing to orders.new');
  });

  it('retains the dismissed draft only in the current environment', async () => {
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'west', selectEnvironment: vi.fn() });
    mockUseCoreNatsStatus.mockReturnValue({ data: { inMsgs: 0, outMsgs: 0 }, isLoading: false } as ReturnType<typeof useCoreNatsStatus>);
    const { rerender } = renderWithProviders(<CoreNatsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish Message' }));
    expect(await screen.findByRole('dialog', { name: /Publish Message.*Europe West \(PROD\)/ })).toBeVisible();
    fireEvent.change(await screen.findByPlaceholderText('Message content'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish Message' }));
    expect(await screen.findByRole('textbox', { name: 'Payload' })).toHaveValue('draft');
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'east', selectEnvironment: vi.fn() });
    rerender(<CoreNatsPage />);
    expect(screen.getByRole('textbox', { name: 'Payload' })).toHaveValue('');
  });

  it('keeps unsent messages and blocks publishing until the server refresh succeeds', async () => {
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() });
    const data = { inMsgs: 0, outMsgs: 0, inBytes: 0, outBytes: 0 };
    const refetch = vi.fn();
    const ready = { data, isLoading: false, refetch } as unknown as ReturnType<typeof useCoreNatsStatus>;
    mockUseCoreNatsStatus.mockReturnValue(ready);
    const { rerender } = renderWithProviders(<CoreNatsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish Message' }));
    fireEvent.change(await screen.findByPlaceholderText('e.g. orders.created'), { target: { value: 'orders' } });
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: 'pending draft' } });
    mockUseCoreNatsStatus.mockReturnValue({ ...ready, error: new Error('Unavailable') } as ReturnType<typeof useCoreNatsStatus>);
    rerender(<CoreNatsPage />);
    expect(screen.getByLabelText('Payload')).toHaveValue('pending draft');
    expect(screen.getByRole('button', { name: 'Publish live message' })).toBeDisabled();
    fireEvent.click(screen.getByText('Retry'));
    expect(refetch).toHaveBeenCalledOnce();
    mockUseCoreNatsStatus.mockReturnValue(ready);
    rerender(<CoreNatsPage />);
    expect(screen.getByLabelText('Payload')).toHaveValue('pending draft');
    expect(screen.getByRole('button', { name: 'Publish live message' })).toBeEnabled();
  });

  it('keeps viewing available without offering read-only users a publish action', () => {
    vi.mocked(useCanOperate).mockReturnValueOnce(false);
    mockUseEnvironmentContext.mockReturnValue({ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() });
    mockUseCoreNatsStatus.mockReturnValue({
      data: { inMsgs: 0, outMsgs: 0, inBytes: 0, outBytes: 0 }, isLoading: false,
    } as ReturnType<typeof useCoreNatsStatus>);
    renderWithProviders(<CoreNatsPage />);
    expect(screen.queryByText('Publish Message')).not.toBeInTheDocument();
    expect(screen.getByText('Subscribe')).toBeVisible();
  });

  it('renders server info when loaded', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseCoreNatsStatus.mockReturnValue({
      data: {
        serverId: 'NATS-SRV-001',
        serverName: 'nats-cluster-1',
        version: '2.10.0',
        host: 'localhost',
        port: 4222,
        connections: 42,
        maxPayload: 1048576,
        jetStreamEnabled: true,
        inMsgs: 50000,
        inBytes: 512,
        outMsgs: 40000,
        outBytes: 819200,
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useCoreNatsStatus>);

    renderWithProviders(<CoreNatsPage />);
    expect(screen.getByText('Core NATS')).toBeInTheDocument();
    expect(screen.getByText('nats-cluster-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish Message' })).toBeInTheDocument();
    expect(screen.getByText('512 B')).toBeVisible();
    expect(screen.getByText('800 KB')).toBeVisible();
  });

  it('shows error when server info not available', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseCoreNatsStatus.mockReturnValue({
      data: undefined,
      isLoading: false,
    } as unknown as ReturnType<typeof useCoreNatsStatus>);

    renderWithProviders(<CoreNatsPage />);
    expect(screen.getByText('Unable to retrieve server information.')).toBeInTheDocument();
  });
});
