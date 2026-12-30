import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { useEnvironments } from '../hooks/useEnvironments';
import { EnvironmentSelector } from './EnvironmentSelector';

vi.mock('../hooks/useEnvironments', () => ({
  useEnvironments: vi.fn(),
}));

const mockUseEnvironments = vi.mocked(useEnvironments);

describe('EnvironmentSelector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders select input', () => {
    mockUseEnvironments.mockReturnValue({
      data: {
        data: {
          items: [],
          totalCount: 0,
          page: 1,
          pageSize: 100,
          totalPages: 0,
          hasNext: false,
          hasPrevious: false,
        },
        freshness: { freshness: 'live', timestamp: '2026-05-05T00:00:00Z' },
      },
    } as unknown as ReturnType<typeof useEnvironments>);

    renderWithProviders(<EnvironmentSelector selectedId={null} onSelect={vi.fn()} />);

    expect(screen.getByPlaceholderText('Select environment')).toBeInTheDocument();
  });

  it('waits for the environment list before flagging a saved selection as unverified', () => {
    mockUseEnvironments.mockReturnValue({ isPending: true } as ReturnType<typeof useEnvironments>);
    const picker = <EnvironmentSelector selectedId="env-1" onSelect={vi.fn()} />;
    const { rerender } = renderWithProviders(picker);
    const input = screen.getByPlaceholderText('Select environment');
    expect(input).toHaveValue('');

    mockUseEnvironments.mockReturnValue({
      isPending: false, data: { data: { items: [] } },
    } as unknown as ReturnType<typeof useEnvironments>);
    rerender(<EnvironmentSelector selectedId="env-1" onSelect={vi.fn()} />);
    expect(input).toHaveValue('Unverified · env-1');
  });

  it('returns keyboard focus to the environment picker after clearing', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    mockUseEnvironments.mockReturnValue({
      data: { data: { items: [{ id: 'env-1', name: 'West' }, { id: 'env-2', name: 'East' }] } },
    } as unknown as ReturnType<typeof useEnvironments>);

    renderWithProviders(<EnvironmentSelector selectedId="env-1" onSelect={onSelect} />);
    const input = screen.getByPlaceholderText('Select environment');
    for (const option of screen.getAllByRole('option', { hidden: true })) option.scrollIntoView = vi.fn();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Clear environment selection' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(null, null);
    expect(input).toHaveFocus();
  });

  it('auto-selects the only available environment when none is selected', async () => {
    const onSelect = vi.fn();
    mockUseEnvironments.mockReturnValue({
      data: {
        data: {
          items: [{
            id: 'env-1',
            name: 'local-dev',
            description: '',
            isEnabled: true,
            isProduction: false,
            connectionStatus: 'Available',
            lastSuccessfulContact: null,
          }],
          totalCount: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        },
        freshness: { freshness: 'live', timestamp: '2026-05-05T00:00:00Z' },
      },
    } as unknown as ReturnType<typeof useEnvironments>);

    renderWithProviders(<EnvironmentSelector selectedId={null} onSelect={onSelect} />);

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('env-1'));
  });

  it('does not auto-select when multiple environments are available', async () => {
    const onSelect = vi.fn();
    mockUseEnvironments.mockReturnValue({
      data: {
        data: {
          items: [
            {
              id: 'env-1',
              name: 'local-dev',
              description: '',
              isEnabled: true,
              isProduction: false,
              connectionStatus: 'Available',
              lastSuccessfulContact: null,
            },
            {
              id: 'env-2',
              name: 'staging',
              description: '',
              isEnabled: true,
              isProduction: false,
              connectionStatus: 'Unknown',
              lastSuccessfulContact: null,
            },
          ],
          totalCount: 2,
          page: 1,
          pageSize: 100,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        },
        freshness: { freshness: 'live', timestamp: '2026-05-05T00:00:00Z' },
      },
    } as unknown as ReturnType<typeof useEnvironments>);

    renderWithProviders(<EnvironmentSelector selectedId={null} onSelect={onSelect} />);

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSelect).not.toHaveBeenCalled();
  });
});
