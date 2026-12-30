import { act, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { getIndexedResources } from '../../../read-model/collections/resource-index.collection';
import { createQueryWrapper } from '../../../test-utils';
import { useDashboard } from '../../dashboard/hooks/useDashboard';
import { useEnvironments, useRegisterEnvironment, useUpdateEnvironment } from './useEnvironments';

afterEach(() => vi.restoreAllMocks());

it('keeps the refreshed list and search index when a pre-registration response arrives last', async () => {
  const { wrapper } = createQueryWrapper();
  const existing = { id: 'ops', name: 'Ops', connectionStatus: 'Available' };
  const created = { id: 'ops-new', name: 'Ops new' };
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  vi.spyOn(apiClient, 'get')
    .mockImplementationOnce(async () => {
      await pending;
      return { data: { items: [{ ...existing, connectionStatus: 'Unavailable' }] }, headers: {} };
    })
    .mockResolvedValue({ data: { items: [existing, created] }, headers: {} });
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: created });

  const { result } = renderHook(() => ({
    list: useEnvironments({ search: 'Ops' }),
    register: useRegisterEnvironment(),
  }), { wrapper });
  const register = result.current.register.mutateAsync({
    name: created.name, serverUrl: 'nats://localhost:4222', credentialType: 'None', isProduction: false,
  });
  try {
    await waitFor(() => expect(result.current.list.data?.data.items).toEqual([existing, created]));
  } finally {
    await act(async () => {
      release();
      await register;
    });
  }

  expect(result.current.list.data?.data.items).toEqual([existing, created]);
  expect(getIndexedResources().find(row => row.environmentId === existing.id)?.status).toBe('Ok');
});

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
