import { act, renderHook, waitFor } from '@testing-library/react';
import { queryKeys } from '../../../api/queryKeys';
import { clearIndexedResources, getIndexedResources } from '../../../read-model/collections/resource-index.collection';
import { monitoringEnvironmentStateCollection } from '../../../read-model/collections';
import { writeMonitoringState } from '../../../read-model/sync/monitoring-hub-sync';
import { syncSearchResults } from '../../../read-model/sync/resource-query-sync';
import { apiClient } from '../../../api/client';
import { createQueryWrapper } from '../../../test-utils';
import { useDashboard } from '../../dashboard/hooks/useDashboard';
import { useEnvironments, useRegisterEnvironment, useUpdateEnvironment } from './useEnvironments';

afterEach(() => {
  vi.restoreAllMocks();
  for (const { environmentId } of getIndexedResources()) clearIndexedResources(environmentId);
});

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

  const affected = [
    queryKeys.streamDetail('env-1', 'orders'), queryKeys.streamMessages('env-1', 'orders', 1, 25),
    queryKeys.consumerDetail('env-1', 'orders', 'billing'), queryKeys.kvKey('env-1', 'settings', 'region'),
    queryKeys.objectInfo('env-1', 'bucket', 'file'), queryKeys.clusterOverview('env-1'),
    queryKeys.coreNatsSubjects('env-1'), queryKeys.environmentDetail('env-1'),
    ['services', 'env-1'], ['relationship-map', 'env-1'], ['search', 'orders'],
  ];
  for (const key of affected) queryClient.setQueryData(key, 'old');
  const unrelated = queryKeys.streamDetail('env-2', 'env-1');
  queryClient.setQueryData(unrelated, 'other');
  syncSearchResults(['env-1', 'env-2'].map(environmentId => ({
    environmentId, resourceId: 'orders', resourceType: 'Stream', displayName: 'Orders',
  })));
  expect(getIndexedResources()).toHaveLength(2);
  writeMonitoringState('env-1', 'Connected', null, false);

  const edit = renderHook(useUpdateEnvironment, { wrapper });
  await act(async () => {
    await edit.result.current.mutateAsync({
      id: 'env-1', name: 'Orders', serverUrl: 'nats://replacement:4222',
      credentialType: 'None', isEnabled: true, isProduction: false,
    });
  });

  for (const key of affected) expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(queryClient.getQueryData(unrelated)).toBe('other');
  expect(getIndexedResources().map(item => item.environmentId)).toEqual(['env-2']);
  expect(monitoringEnvironmentStateCollection.has('env-1')).toBe(false);

  const reopened = dashboard();
  expect(reopened.result.current.data?.environment.connectionStatus).not.toBe('Available');
  await waitFor(() => expect(reopened.result.current.data?.environment.connectionStatus).toBe('Unknown'));
});
