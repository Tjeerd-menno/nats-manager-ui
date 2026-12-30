import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test-utils';
import AuditPage from './AuditPage';

let selectedEnvironmentId: string | null;

vi.mock('../environments/EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId }),
}));

vi.mock('../environments/hooks/useEnvironmentChoices', () => ({
  useEnvironmentChoices: () => [{ id: 'env-1', name: 'West' }, { id: 'env-2', name: 'Staging' }],
}));

vi.mock('./hooks/useAudit', () => ({
  useAuditEvents: vi.fn(),
}));

import { useAuditEvents } from './hooks/useAudit';
const mockUseAuditEvents = vi.mocked(useAuditEvents);

describe('AuditPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectedEnvironmentId = 'env-1';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows loading state', () => {
    mockUseAuditEvents.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useAuditEvents>);

    const { container } = renderWithProviders(<AuditPage />);
    expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument();
  });

  it('renders seven columns when all 840px are available', () => {
    mockUseAuditEvents.mockReturnValue({
      data: {
        items: [
          {
            id: 'ae-1',
            environmentId: 'env-1',
            actionType: 'CreateStream',
            resourceType: 'Stream',
            resourceId: 'orders',
            performedBy: 'admin',
            timestamp: new Date().toISOString(),
            details: '{}',
            outcome: 'Success',
            actorId: 'u-1',
            actorName: 'admin',
          },
        ],
        totalPages: 1,
        totalCount: 1,
        page: 1,
        pageSize: 50,
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useAuditEvents>);

    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(840);
    renderWithProviders(<AuditPage />);
    expect(screen.getByText('Audit Log')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(7);
    expect(screen.getByText('Create Stream')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'West' })).toBeVisible();
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ environmentId: 'env-1' }));
  });

  it.each([488, 839])('keeps target, outcome and metadata together in %ipx of available space', width => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    const timestamp = '2026-03-16T12:00:00Z';
    mockUseAuditEvents.mockReturnValue({
      data: { items: [{
        id: 'a1', actionType: 'Delete', resourceName: 'ORDERS', outcome: 'Failure',
        environmentId: 'env-1', actorName: 'admin', resourceType: 'Stream', timestamp,
      }] },
    } as unknown as ReturnType<typeof useAuditEvents>);
    renderWithProviders(<AuditPage />);
    const event = screen.getByRole('cell');
    expect(event).toHaveTextContent(/Delete.*Failure.*Stream.*ORDERS.*West.*admin/);
    expect(event).toHaveTextContent(new Date(timestamp).toLocaleString());
  });

  it('presents readable labels and keeps the original query values', async () => {
    const user = userEvent.setup();
    mockUseAuditEvents.mockReturnValue({ data: { items: [] } } as unknown as ReturnType<typeof useAuditEvents>);
    renderWithProviders(<AuditPage />);
    await user.click(screen.getByRole('combobox', { name: 'Resource type' }));
    await user.click(await screen.findByRole('option', { name: 'KV Bucket' }));
    await user.click(screen.getByRole('combobox', { name: 'Action type' }));
    await user.click(await screen.findByRole('option', { name: 'Permission Change' }));
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      resourceType: 'KvBucket', actionType: 'PermissionChange',
    }));

    await user.tab();
    expect(screen.getByRole('button', { name: 'Clear action filter' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('combobox', { name: 'Action type' })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Clear resource filter' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('combobox', { name: 'Resource type' })).toHaveFocus();
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      resourceType: undefined, actionType: undefined,
    }));
  });

  it('resets the page on filter and scope changes', async () => {
    const user = userEvent.setup();
    mockUseAuditEvents.mockReturnValue({
      data: { items: [], totalCount: 90, pageSize: 50 },
    } as unknown as ReturnType<typeof useAuditEvents>);
    renderWithProviders(<AuditPage />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    await user.click(screen.getByRole('combobox', { name: 'Action type' }));
    await user.click(await screen.findByRole('option', { name: 'Delete' }));
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, actionType: 'Delete' }));
    await user.click(screen.getByText('2'));
    const scope = screen.getByRole('combobox', { name: 'Scope' });
    expect(scope).toHaveDisplayValue('West');
    await user.selectOptions(scope, 'All environments and global events');
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, actionType: 'Delete', environmentId: undefined }));
    await user.selectOptions(scope, 'West');
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, actionType: 'Delete', environmentId: 'env-1' }));
  });

  it('keeps filters and explicit all-environment scope across header changes', async () => {
    const user = userEvent.setup();
    mockUseAuditEvents.mockReturnValue({
      data: { items: [], totalCount: 90, pageSize: 50 },
    } as unknown as ReturnType<typeof useAuditEvents>);
    const { rerender } = renderWithProviders(<AuditPage />);
    await user.click(screen.getByRole('combobox', { name: 'Action type' }));
    await user.click(await screen.findByRole('option', { name: 'Create' }));
    await user.click(screen.getByRole('combobox', { name: 'Resource type' }));
    await user.click(await screen.findByRole('option', { name: 'Stream' }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    const filters = { actionType: 'Create', resourceType: 'Stream', pageSize: 50 };
    mockUseAuditEvents.mockClear();
    selectedEnvironmentId = 'env-2';
    rerender(<AuditPage />);
    expect(mockUseAuditEvents).toHaveBeenNthCalledWith(1, { ...filters, environmentId: 'env-2', page: 1 });
    const scope = screen.getByRole('combobox', { name: 'Scope' });
    expect(scope).toHaveDisplayValue('Staging');

    await user.selectOptions(scope, 'All environments and global events');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    selectedEnvironmentId = 'env-1';
    rerender(<AuditPage />);
    expect(scope).toHaveDisplayValue('All environments and global events');
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith({ ...filters, environmentId: undefined, page: 2 });
    await user.selectOptions(scope, 'West');
    expect(mockUseAuditEvents).toHaveBeenLastCalledWith({ ...filters, environmentId: 'env-1', page: 1 });
  });

  it('allows retrying a failed audit query in place', async () => {
    const refetch = vi.fn();
    mockUseAuditEvents.mockReturnValue({ error: new Error(), refetch } as unknown as ReturnType<typeof useAuditEvents>);
    renderWithProviders(<AuditPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load audit events');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('renders empty state when no events', () => {
    mockUseAuditEvents.mockReturnValue({
      data: { items: [], totalPages: 0, totalCount: 0, page: 1, pageSize: 50 },
      isLoading: false,
    } as unknown as ReturnType<typeof useAuditEvents>);

    renderWithProviders(<AuditPage />);
    expect(screen.getByRole('cell', { name: 'No audit events found' })).toBeVisible();
  });
});
