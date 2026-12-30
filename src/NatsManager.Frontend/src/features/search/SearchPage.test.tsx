import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test-utils';
import { BookmarkList, BookmarkSearch, GlobalSearch } from './SearchPage';
import { useBookmarks, useCreateBookmark, useDeleteBookmark, useSearch } from './hooks/useSearch';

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

  it('explains the minimum before searching and while one character is entered', async () => {
    const user = userEvent.setup();
    renderSearch(<GlobalSearch />);
    const input = screen.getByPlaceholderText('Search bookmarks...');
    expect(input).toHaveAccessibleDescription('Type at least 2 characters to search.');
    await user.type(input, 'o');
    expect(input).toHaveAccessibleDescription('Type at least 2 characters to search.');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('opens the first available result from the keyboard', async () => {
    mockUseSearch.mockReturnValue({
      data: [{ environmentId: 'env-1', resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' }],
      isLoading: false,
    } as ReturnType<typeof useSearch>);
    const user = userEvent.setup();
    renderSearch(<GlobalSearch />);
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const option = await screen.findByRole('option', { name: /orders.*development/i });
    option.scrollIntoView = vi.fn();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(navigate).toHaveBeenCalledWith('/jetstream/streams/orders', { state: { environmentId: 'env-1' } });
  });

  it('exposes bookmark results and explains how to reopen them after Escape', async () => {
    const user = userEvent.setup();
    renderSearch(<BookmarkSearch environmentId="env-1" />);
    const trigger = screen.getByRole('button', { name: 'Search bookmarks' });
    await user.click(trigger);
    const input = screen.getByRole('combobox', { name: 'Search bookmarks', expanded: false });
    await user.type(input, 'or');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
    await user.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAccessibleDescription(/down arrow/i);
    expect(input).toHaveValue('or');
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Backspace}{ArrowDown}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('leaves focus on the destination when a search result opens', async () => {
    mockUseSearch.mockReturnValue({
      data: [{ environmentId: 'env-1', resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' }],
      isLoading: false,
    } as ReturnType<typeof useSearch>);
    const user = userEvent.setup();
    renderSearch(<><BookmarkSearch environmentId="env-1" /><h1 tabIndex={-1}>Orders</h1></>);
    const heading = screen.getByRole('heading', { name: 'Orders' });
    navigate.mockImplementationOnce(() => heading.focus());
    await user.click(screen.getByRole('button', { name: 'Search bookmarks' }));
    const input = screen.getByPlaceholderText('Search bookmarks...');
    await user.type(input, 'or');
    const option = await screen.findByRole('option', { name: /orders.*development/i });
    option.scrollIntoView = vi.fn();
    await user.keyboard('{ArrowDown}');
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
      act(() => { vi.runOnlyPendingTimers(); });
      expect(heading).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes a server error from zero bookmarks', async () => {
    const refetch = vi.fn();
    mockUseSearch.mockReturnValue({ data: [], isLoading: false, isError: true, refetch } as unknown as ReturnType<typeof useSearch>);
    renderSearch(<GlobalSearch />);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    expect(screen.getByRole('alert')).toHaveTextContent('Search unavailable');
    expect(screen.queryByText('No bookmarks match')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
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
    const production = await screen.findByRole('option', { name: /orders.*production/i });
    expect(screen.getByRole('option', { name: /orders.*environment unavailable/i })).toHaveAttribute('data-combobox-disabled');
    await user.click(production);

    expect(navigate).toHaveBeenCalledWith(path, { state: { environmentId: 'env-2' } });
  });

  it.each(['click', 'keyboard'])('keeps the bookmark destination after results reorder (%s)', async (method) => {
    const user = userEvent.setup();
    const dev = { environmentId: 'env-1', resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' };
    const prod = { ...dev, environmentId: 'env-2' };
    mockUseSearch.mockReturnValue({ data: [dev, prod], isLoading: false } as ReturnType<typeof useSearch>);
    const { rerender } = renderSearch(<GlobalSearch />);
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const option = await screen.findByRole('option', { name: /orders.*production/i });

    if (method === 'keyboard') {
      for (const result of screen.getAllByRole('option')) result.scrollIntoView = vi.fn();
      await user.keyboard('{ArrowDown}{ArrowDown}');
      expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', option.id);
    }

    mockUseSearch.mockReturnValue({ data: [prod, dev], isLoading: false } as ReturnType<typeof useSearch>);
    rerender(<GlobalSearch />);
    expect(screen.getAllByRole('option')[0]).toBe(option);
    if (method === 'keyboard') await user.keyboard('{Enter}');
    else await user.click(option);
    expect(navigate).toHaveBeenCalledWith('/jetstream/streams/orders', { state: { environmentId: 'env-2' } });
  });

  it('does not open a replacement bookmark when the highlighted one disappears', async () => {
    const user = userEvent.setup();
    const result = { environmentId: 'env-1', resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' };
    mockUseSearch.mockReturnValue({ data: [result], isLoading: false } as ReturnType<typeof useSearch>);
    const { rerender } = renderSearch(<GlobalSearch />);
    await user.type(screen.getByPlaceholderText('Search bookmarks...'), 'or');
    const option = await screen.findByRole('option', { name: /orders.*development/i });
    option.scrollIntoView = vi.fn();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', option.id);

    mockUseSearch.mockReturnValue({ data: [{ ...result, environmentId: 'env-2' }], isLoading: false } as ReturnType<typeof useSearch>);
    rerender(<GlobalSearch />);
    expect(await screen.findByRole('option', { name: /orders.*production/i })).toBeVisible();
    await user.keyboard('{Enter}');
    expect(navigate).not.toHaveBeenCalled();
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
    const order = await screen.findByRole('option', { name: /orders.*production/i });
    expect(screen.getByPlaceholderText('Select environment')).toHaveValue('Production');
    expect(screen.getByRole('option', { name: /orders.*environment unavailable/i })).toHaveAttribute('data-combobox-disabled');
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
    const result = await screen.findByRole('option', { name: /orders\/1\.json.*development/i });
    await user.click(result);
    expect(navigate).not.toHaveBeenCalled();
    expect(result).toHaveAttribute('data-combobox-disabled');
    expect(result).toHaveTextContent(/unsupported object name/i);
  });
});

describe('BookmarkList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigate.mockReset();
  });

  it('saves the current consumer with the parent stream and environment', async () => {
    const mutate = vi.fn();
    vi.mocked(useCreateBookmark).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<typeof useCreateBookmark>);
    mockUseBookmarks.mockReturnValue({ data: [], isLoading: false } as unknown as ReturnType<typeof useBookmarks>);
    vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [{ id: 'dev', name: 'Development' }] }, headers: {} });
    renderWithProviders(<BookmarkSearch environmentId="dev" />, { route: '/jetstream/streams/orders/consumers/billing' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search bookmarks' }));
    await user.click(await screen.findByRole('button', { name: 'Save bookmark' }));
    expect(mutate).toHaveBeenCalledWith({
      environmentId: 'dev', resourceType: 'Consumer', resourceId: 'orders/billing', displayName: 'orders/billing',
    });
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
    await user.click(screen.getByRole('button', { name: /^customer 42.*KV key/i }));
    const remove = screen.getByRole('button', { name: 'Remove bookmark Customer 42 from Production' });
    await user.click(remove);
    expect(screen.getByText('Remove the bookmark for “Customer 42” in Production?')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deleteBookmark).not.toHaveBeenCalled();
    expect(remove).toHaveFocus();
    await user.click(remove);
    await user.click(screen.getByRole('button', { name: 'Remove bookmark' }));

    expect(navigate).toHaveBeenCalledWith('/kv/buckets/orders-bucket/keys/customer%2F42', { state: { environmentId: 'env-2' } });
    expect(deleteBookmark).toHaveBeenCalledWith('bookmark-1');
  });
});
