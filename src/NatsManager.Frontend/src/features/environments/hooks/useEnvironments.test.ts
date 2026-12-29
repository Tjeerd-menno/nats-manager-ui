import { act, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { createQueryWrapper } from '../../../test-utils';
import { useDashboard } from '../../dashboard/hooks/useDashboard';
import { useUpdateEnvironment } from './useEnvironments';

afterEach(() => vi.restoreAllMocks());

it('never shows the previous server\'s health on returning to the dashboard after an edit', async () => {
  const { wrapper, queryClient } = createQueryWrapper();
  queryClient.setDefaultOptions({ queries: { staleTime: 30_000 } });
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: { environment: { connectionStatus: 'Available' } } })
    .mockResolvedValueOnce({ data: { environment: { connectionStatus: 'Unknown' } } });
  vi.spyOn(apiClient, 'put').mockResolvedValue({});
  const dashboard = () => renderHook(() => useDashboard('env-1'), { wrapper });
  const initial = dashboard();
  await waitFor(() => expect(initial.result.current.data?.environment.connectionStatus).toBe('Available'));
  initial.unmount();

  const edit = renderHook(useUpdateEnvironment, { wrapper });
  await act(async () => {
    await edit.result.current.mutateAsync({
      id: 'env-1', name: 'Orders', serverUrl: 'nats://replacement:4222',
      credentialType: 'None', isEnabled: true, isProduction: false,
    });
  });

  const reopened = dashboard();
  expect(reopened.result.current.data?.environment.connectionStatus).not.toBe('Available');
  await waitFor(() => expect(reopened.result.current.data?.environment.connectionStatus).toBe('Unknown'));
});
