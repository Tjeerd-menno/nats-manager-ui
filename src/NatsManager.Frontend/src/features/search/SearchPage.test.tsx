import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test-utils';
import { BookmarkList, GlobalSearch } from './SearchPage';
import { useBookmarks, useDeleteBookmark, useSearch } from './hooks/useSearch';

import { EnvironmentSelector } from '../environments/components/EnvironmentSelector';
import { apiClient } from '../../api/client';

const navigate = vi.fn();

function renderSearch(ui: React.ReactElement) {
  vi.spyOn(apiClient, 'get').mockResolvedValue({
    data: { items: [{ id: 'env-1', name: 'Development' }, { id: 'env-2', name: 'Production' }] },
    headers: {},
  });
  return renderWithProviders(ui);
}

afterEach(() => vi.restoreAllMocks());

vi.mock('./hooks/useSearch', () => ({
  useSearch: vi.fn(() => ({ data: undefined, isLoading: false })),
  useBookmarks: vi.fn(() => ({ data: undefined, isLoading: false })),
  useDeleteBookmark: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useCreateBookmark: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('@mantine/hooks', async () => {
  const actual = await vi.importActual('@mantine/hooks');
  return {
    ...actual,
    useDebouncedValue: vi.fn((value: string) => [value]),
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigate,
  };
});

const mockUseSearch = vi.mocked(useSearch);
const mockUseBookmarks = vi.mocked(useBookmarks);
const mockUseDeleteBookmark = vi.mocked(useDeleteBookmark);

describe('GlobalSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigate.mockReset();
  });

  it('renders search input', () => {
    renderSearch(<GlobalSearch />);
    expect(screen.getByPlaceholderText('Search bookmarks...')).toBeInTheDocument();
  });

  it('shows an empty-state message when a search has no matches', async () => {
    const user = userEvent.setup();

    mockUseSearch.mockReturnValue({
      data: [],
      isLoading: false,
    } as unknown as ReturnType<typeof useSearch>);

    renderSearch(<GlobalSearch />);

    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');

    expect(await screen.findByText('No bookmarks match')).toBeInTheDocument();
  });

  it.each([
    ['Stream', '/jetstream/streams/orders'],
    ['KvBucket', '/kv/buckets/orders'],
    ['ObjectBucket', '/objectstore/buckets/orders'],
    ['ObjectItem', '/objectstore/buckets/orders'],
    ['Service', '/services/orders'],
  ])('opens a same-named %s only in its available environment', async (resourceType, path) => {
    const user = userEvent.setup();
    mockUseSearch.mockReturnValue({
      data: ['env-1', 'env-2', 'env-removed'].map(environmentId => ({
        environmentId, resourceType, resourceId: 'orders', displayName: 'Orders',
      })),
      isLoading: false,
    } as ReturnType<typeof useSearch>);

    renderSearch(<GlobalSearch />);
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const production = await screen.findByRole('button', { name: /orders.*production/i });
    expect(screen.getByRole('button', { name: /orders.*environment unavailable/i })).toBeDisabled();
    await user.click(production);

    expect(navigate).toHaveBeenCalledWith(path, { state: { environmentId: 'env-2' } });
  });

  it('resolves authorized off-page results and labels the selected environment without opening unavailable ones', async () => {
    const user = userEvent.setup();
    const items = Array.from({ length: 100 }, (_, i) => ({ id: `env-${i}`, name: `Dev ${i}` }));
    const production = { id: 'env-100', name: 'Production', connectionStatus: 'Available' };
    vi.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/environments') {
        return { data: { items, page: 1, totalPages: 2, totalCount: 101, hasNext: true }, headers: {} };
      }
      if (url === '/environments/env-100') return { data: production, headers: {} };
      throw new Error('Forbidden');
    });
    mockUseSearch.mockReturnValue({
      data: ['env-100', 'env-denied'].map(environmentId => ({
        environmentId, resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders',
      })),
      isLoading: false,
    } as ReturnType<typeof useSearch>);

    renderWithProviders(<><GlobalSearch /><EnvironmentSelector selectedId="env-100" onSelect={vi.fn()} /></>);
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const order = await screen.findByRole('button', { name: /orders.*production/i });
    expect(screen.getByPlaceholderText('Select environment')).toHaveValue('Production');
    expect(screen.getByRole('button', { name: /orders.*environment unavailable/i })).toBeDisabled();
    await user.click(order);
    expect(navigate).toHaveBeenCalledWith('/jetstream/streams/orders', { state: { environmentId: 'env-100' } });
  });

  it('explains why a nested object cannot open without changing environments', async () => {
    const user = userEvent.setup();

    mockUseSearch.mockReturnValue({
      data: [
        {
          environmentId: 'env-1',
          resourceType: 'ObjectItem',
          resourceId: 'orders-bucket/incoming/orders/1.json',
          displayName: 'orders/1.json',
          description: 'Incoming order payload',
        },
      ],
      isLoading: false,
    } as unknown as ReturnType<typeof useSearch>);

    renderSearch(<GlobalSearch />);

    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const result = await screen.findByRole('button', { name: /orders\/1\.json.*development/i });
    await user.click(result);
    expect(navigate).not.toHaveBeenCalled();
    expect(result).toBeDisabled();
    expect(result).toHaveTextContent(/unsupported object name/i);
  });
});

describe('BookmarkList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigate.mockReset();
  });

  it('shows a skeleton while bookmarks are loading', () => {
    mockUseBookmarks.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useBookmarks>);

    const { container } = renderSearch(<BookmarkList />);

    expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument();
  });

  it('shows an empty state when no bookmarks exist', () => {
    mockUseBookmarks.mockReturnValue({
      data: [],
      isLoading: false,
    } as unknown as ReturnType<typeof useBookmarks>);

    renderSearch(<BookmarkList />);

    expect(screen.getByText('No bookmarks yet')).toBeInTheDocument();
  });

  it('navigates to bookmark targets and deletes bookmarks', async () => {
    const user = userEvent.setup();
    const deleteBookmark = vi.fn();

    mockUseBookmarks.mockReturnValue({
      data: [
        {
          id: 'bookmark-1',
          userId: 'user-1',
          resourceType: 'KvKey',
          resourceId: 'orders-bucket/customer/42',
          displayName: 'Customer 42',
          environmentId: 'env-2',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      isLoading: false,
    } as unknown as ReturnType<typeof useBookmarks>);
    mockUseDeleteBookmark.mockReturnValue({
      mutate: deleteBookmark,
      isPending: false,
    } as unknown as ReturnType<typeof useDeleteBookmark>);

    renderSearch(<BookmarkList />);

    await waitFor(() => expect(screen.getByRole('button', { name: /^customer 42/i })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /^customer 42/i }));
    await user.click(screen.getByRole('button', { name: 'Delete bookmark Customer 42' }));

    expect(navigate).toHaveBeenCalledWith('/kv/buckets/orders-bucket/keys/customer%2F42', { state: { environmentId: 'env-2' } });
    expect(deleteBookmark).toHaveBeenCalledWith('bookmark-1');
  });
});
