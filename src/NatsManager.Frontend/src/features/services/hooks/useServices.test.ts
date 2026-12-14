import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { useTestService } from './useServices';

vi.mock('../../../api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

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
