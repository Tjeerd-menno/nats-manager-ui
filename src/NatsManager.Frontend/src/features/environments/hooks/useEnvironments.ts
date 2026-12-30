import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { apiClient, extractDataFreshness, extractProblemDetails } from '../../../api/client';
import { apiEndpoints } from '../../../api/endpoints';
import { queryKeys } from '../../../api/queryKeys';
import type { PaginatedResult, PaginatedQueryParams, DataFreshness } from '../../../api/types';
import type {
  EnvironmentListItem,
  EnvironmentDetail,
  RegisterEnvironmentRequest,
  RegisterEnvironmentResult,
  UpdateEnvironmentRequest,
  TestConnectionResult,
} from '../types';
import { syncEnvironmentStatus, syncEnvironmentStatuses } from '../../../read-model/sync/environment-status-sync';

export function useEnvironments(params?: PaginatedQueryParams) {
  return useQuery({
    queryKey: queryKeys.environmentList(params),
    queryFn: async ({ signal }): Promise<{ data: PaginatedResult<EnvironmentListItem>; freshness: DataFreshness }> => {
      const response = await apiClient.get(apiEndpoints.environments(), { params, signal });
      const data = response.data as PaginatedResult<EnvironmentListItem>;
      if (!signal.aborted) syncEnvironmentStatuses(data.items);
      return {
        data,
        freshness: extractDataFreshness(response.headers as Record<string, string>),
      };
    },
  });
}

export function environmentDetailQuery(id: string | undefined) {
  return {
    queryKey: queryKeys.environmentDetail(id),
    queryFn: async (): Promise<EnvironmentDetail> => {
      const response = await apiClient.get(apiEndpoints.environmentDetail(id));
      const data = response.data as EnvironmentDetail;
      syncEnvironmentStatus(data);
      return data;
    },
    enabled: !!id,
  };
}

export function useEnvironment(id: string | undefined) {
  return useQuery(environmentDetailQuery(id));
}

export function useRegisterEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: RegisterEnvironmentRequest): Promise<RegisterEnvironmentResult> => {
      const response = await apiClient.post(apiEndpoints.environments(), data);
      return response.data as RegisterEnvironmentResult;
    },
    onSuccess: async () => {
      // Invalidation alone can reuse a first list request that started before registration.
      await queryClient.cancelQueries({ queryKey: queryKeys.environmentListRoot() });
      return queryClient.invalidateQueries({ queryKey: queryKeys.environments() });
    },
  });
}

export function useUpdateEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: UpdateEnvironmentRequest & { id: string }) => {
      await apiClient.put(apiEndpoints.environmentDetail(id), data);
    },
    onSuccess: (_, { id }) => {
      // The same environment ID may now point to a different server.
      queryClient.removeQueries({ queryKey: queryKeys.dashboard(id), exact: true });
      return queryClient.invalidateQueries({ queryKey: queryKeys.environments() });
    },
  });
}

export function useDeleteEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(apiEndpoints.environmentDetail(id));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.environments() }),
  });
}

export function useTestConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<TestConnectionResult> => {
      const response = await apiClient.post(apiEndpoints.environmentTest(id));
      return response.data as TestConnectionResult;
    },
    onSettled: (_, error) => {
      if (error) {
        const problem = extractProblemDetails(error);
        if (problem?.status !== 409 && problem?.status !== 404) return;
        if (problem.status === 409) {
          notifications.show({ color: 'orange', message: problem.detail ?? 'Connection settings changed. Test again.' });
        }
      }
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.environments() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot() }),
      ]);
    },
  });
}

export function useEnableDisableEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, enable }: { id: string; enable: boolean }) => {
      await apiClient.post(apiEndpoints.environmentEnable(id), { enable });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.environments() }),
  });
}
