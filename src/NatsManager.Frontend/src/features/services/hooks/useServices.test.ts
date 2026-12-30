import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { createQueryWrapper } from '../../../test-utils';
import { useService, useTestService } from './useServices';

vi.mock('../../../api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

it.each([['node-b', 'node-b'], ['gone', null]])('keeps instance %s distinct when names repeat', async (id, expected) => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: [
    { name: 'orders', id: 'node-a' },
    { name: 'orders', id: 'node-b' },
  ] });
  const { wrapper } = createQueryWrapper();
  const { result } = renderHook(() => useService('env-1', 'orders', id), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.id ?? null).toBe(expected);
  expect(apiClient.get).toHaveBeenCalledWith('/environments/env-1/services');
});

describe('useTestService', () => {
  it('returns the response text from the API envelope', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { response: 'pong' } });
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = renderHook(() => useTestService('env-1'), { wrapper });

    result.current.mutate({ serviceName: 'svc', subject: 'svc.ping' });

    await waitFor(() => expect(result.current.data).toBe('pong'));
  });
});
