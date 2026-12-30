import { Link, useLocation, useNavigate } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { StreamList } from './StreamList';

vi.mock('../../../shared/useCanOperate', () => ({ useCanOperate: () => true }));

vi.mock('../hooks/useJetStream', () => ({
  useStreams: vi.fn(),
  useCreateStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'West (Production)' }));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

import { useStreams } from '../hooks/useJetStream';
const mockUseStreams = vi.mocked(useStreams);

describe('StreamList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('debounces typing and resets the page when committing a search', async () => {
    const user = userEvent.setup();
    mockUseStreams.mockReturnValue({ isLoading: true } as ReturnType<typeof useStreams>);
    renderWithProviders(<StreamList />, { route: '/jetstream/streams?page=3' });
    await user.type(screen.getByRole('textbox', { name: 'Search streams' }), 'orders');
    await waitFor(() => expect(mockUseStreams).toHaveBeenLastCalledWith('env-1', { page: 1, pageSize: 25, search: 'orders' }));
    expect(new Set(mockUseStreams.mock.calls.map(([, params]) => params?.search))).toEqual(new Set([undefined, 'orders']));
  });

  it('resets the draft on navigation within the same list', async () => {
    const user = userEvent.setup();
    mockUseStreams.mockReturnValue({ isLoading: true } as ReturnType<typeof useStreams>);
    function Navigation() {
      const navigate = useNavigate();
      return <><Link to="/jetstream/streams">Streams</Link><button onClick={() => void navigate(-1)}>Back</button></>;
    }
    renderWithProviders(<><StreamList /><Navigation /></>, { route: '/jetstream/streams?search=old' });
    const input = screen.getByRole('textbox', { name: 'Search streams' });
    await user.type(input, 'orders');
    await user.click(screen.getByRole('link', { name: 'Streams' }));
    expect(input).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(input).toHaveValue('old');
  });

  it('uses the URL when returning to a filtered page', () => {
    mockUseStreams.mockReturnValue({ isLoading: true } as ReturnType<typeof useStreams>);
    renderWithProviders(<StreamList />, { route: '/jetstream/streams?search=orders&page=3' });
    expect(mockUseStreams).toHaveBeenCalledWith('env-1', { page: 3, pageSize: 25, search: 'orders' });
    expect(screen.getByDisplayValue('orders')).toBeVisible();
  });

  it('keeps failures out of the empty onboarding state', () => {
    mockUseStreams.mockReturnValue({ error: new Error(), isLoading: false } as ReturnType<typeof useStreams>);
    renderWithProviders(<StreamList />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load streams');
    expect(screen.queryByText(/no streams|create stream/i)).not.toBeInTheDocument();
  });

  it('shows loading state', () => {
    mockUseStreams.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as ReturnType<typeof useStreams>);

    renderWithProviders(<StreamList />);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it('links the stream to the selected environment with the current filters and page', async () => {
    const user = userEvent.setup();
    mockUseStreams.mockReturnValue({
      data: {
        items: [
          { name: 'orders#1', description: 'Order events', subjects: ['orders.>'], messages: 100, bytes: 2048, consumerCount: 2, retentionPolicy: 'Limits' },
        ],
        totalPages: 1,
        totalCount: 1,
        page: 1,
        pageSize: 25,
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useStreams>);

    function Location() {
      const { pathname, search } = useLocation();
      return <output>{pathname}{search}</output>;
    }
    renderWithProviders(<><StreamList /><Location /></>, { route: '/jetstream/streams?search=ord&page=3&environmentId=stale' });
    const path = '/jetstream/streams/orders%231?search=ord&page=3&environmentId=env-1';
    const link = screen.getByRole('link', { name: 'orders#1' });
    expect(link).toHaveAttribute('href', path);
    expect(screen.queryByRole('button', { name: 'Open orders#1' })).not.toBeInTheDocument();
    await user.click(screen.getByText('orders.>'));
    expect(screen.getByRole('status')).toHaveTextContent(path);
  });

  it('keeps retention and counts beside the stream name on narrow screens', () => {
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 62em)',
    }));
    try {
      mockUseStreams.mockReturnValue({
        data: { items: [{ name: 'orders', subjects: ['orders.>'], messages: 100, bytes: 2048, consumerCount: 2, retentionPolicy: 'Limits' }] },
      } as unknown as ReturnType<typeof useStreams>);
      renderWithProviders(<StreamList />);
      expect(screen.getAllByRole('cell')).toHaveLength(1);
      expect(screen.getAllByRole('cell')[0]).toHaveTextContent(/orders.*Retention Limits.*Messages 100.*Consumers 2/);
      expect(screen.getByRole('link', { name: 'orders' })).toBeVisible();
    } finally {
      match.mockRestore();
    }
  });

  it('shows empty state when no streams', () => {
    mockUseStreams.mockReturnValue({
      data: { items: [], totalPages: 0, totalCount: 0, page: 1, pageSize: 25 },
      isLoading: false,
    } as unknown as ReturnType<typeof useStreams>);

    renderWithProviders(<StreamList />);
    expect(screen.getByText(/no streams/i)).toBeInTheDocument();
  });
});
