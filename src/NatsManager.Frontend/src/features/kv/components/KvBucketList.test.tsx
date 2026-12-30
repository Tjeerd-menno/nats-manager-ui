import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test-utils';
import { KvBucketList } from './KvBucketList';

vi.mock('../hooks/useKv', () => ({
  useKvBuckets: vi.fn(),
  useDeleteKvBucket: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useCreateKvBucket: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

vi.mock('@mantine/modals', () => ({
  modals: { openConfirmModal: vi.fn() },
}));

import { useKvBuckets } from '../hooks/useKv';
const mockUseKvBuckets = vi.mocked(useKvBuckets);

describe('KvBucketList', () => {
  const defaultProps = { canOperate: true };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading state', () => {
    mockUseKvBuckets.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as ReturnType<typeof useKvBuckets>);

    renderWithProviders(<KvBucketList {...defaultProps} />);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it('keeps bucket identity, metrics and actions in the same compact row', () => {
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 62em)',
    }));
    try {
      mockUseKvBuckets.mockReturnValue({
        data: { items: [{ bucketName: 'config', keyCount: 10, byteCount: 512, history: 3, ttl: 30 }] },
      } as unknown as ReturnType<typeof useKvBuckets>);
      renderWithProviders(<KvBucketList {...defaultProps} />);
      expect(screen.getAllByRole('cell')).toHaveLength(2);
      expect(screen.getAllByRole('cell')[0]).toHaveTextContent(/config.*Keys 10.*512 B.*History 3.*TTL 30s/);
      expect(screen.getByRole('button', { name: 'Delete config' })).toBeVisible();
      expect(screen.getByRole('link', { name: 'config' })).toHaveAttribute('href', '/kv/buckets/config');
    } finally {
      match.mockRestore();
    }
  });

  it('clears a no-match filter and restores bucket rows', async () => {
    const user = userEvent.setup();
    mockUseKvBuckets.mockReturnValue({
      data: {
        items: [
          { bucketName: 'config', keyCount: 10, byteCount: 1024, history: 1, ttl: null },
          { bucketName: 'sessions', keyCount: 5, byteCount: 512, history: 1, ttl: null },
        ],
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useKvBuckets>);

    renderWithProviders(<KvBucketList {...defaultProps} />);
    expect(screen.getByText('config')).toBeInTheDocument();
    expect(screen.getByText('sessions')).toBeInTheDocument();
    const search = screen.getByRole('textbox', { name: 'Search buckets' });
    await user.type(search, 'zzzz');
    expect(screen.getByRole('status')).toHaveTextContent('No buckets match this search.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all buckets' }));
    expect(search).toHaveValue('');
    expect(screen.getByText('config')).toBeVisible();
  });

  it('shows empty state when no buckets', () => {
    mockUseKvBuckets.mockReturnValue({
      data: { items: [] },
      isLoading: false,
    } as unknown as ReturnType<typeof useKvBuckets>);

    renderWithProviders(<KvBucketList {...defaultProps} />);
    expect(screen.getByText(/no.*bucket/i)).toBeInTheDocument();
  });
});
