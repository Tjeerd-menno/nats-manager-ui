import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractDataFreshness } from '../../../api/client';
import { apiEndpoints } from '../../../api/endpoints';
import { queryKeys } from '../../../api/queryKeys';
import { refreshList } from '../../../api/refreshList';
import type { PaginatedResult, PaginatedQueryParams } from '../../../api/types';
import type { StreamListItem, StreamDetail, ConsumerInfo, CreateStreamRequest, UpdateStreamRequest, CreateConsumerRequest, StreamMessageItem } from '../types';
import { syncConsumer, syncStreamDetail, syncStreams } from '../../../read-model/sync/jetstream-query-sync';

export function useStreams(environmentId: string | null, params?: PaginatedQueryParams) {
  return useQuery({
    queryKey: queryKeys.streams(environmentId, params),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get(apiEndpoints.streamList(environmentId), { params, signal });
      const data = response.data as PaginatedResult<StreamListItem>;
      if (environmentId && !signal.aborted) syncStreams(environmentId, data.items);
      return data;
    },
    enabled: !!environmentId,
  });
}

export function useStream(environmentId: string | null, streamName: string | undefined) {
  return useQuery({
    queryKey: queryKeys.streamDetail(environmentId, streamName),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get(apiEndpoints.streamDetail(environmentId, streamName), { signal });
      const data = response.data as StreamDetail;
      if (environmentId) syncStreamDetail(environmentId, data);
      return { ...data, observation: extractDataFreshness(response.headers) };
    },
    enabled: !!environmentId && !!streamName,
  });
}

export function useConsumer(environmentId: string | null, streamName: string | undefined, consumerName: string | undefined) {
  return useQuery({
    queryKey: queryKeys.consumerDetail(environmentId, streamName, consumerName),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get(apiEndpoints.consumerDetail(environmentId, streamName, consumerName), { signal });
      const data = response.data as ConsumerInfo;
      if (environmentId && streamName) syncConsumer(environmentId, streamName, data);
      return { ...data, observation: extractDataFreshness(response.headers) };
    },
    enabled: !!environmentId && !!streamName && !!consumerName,
  });
}

export function useCreateStream(environmentId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateStreamRequest) => {
      await apiClient.post(apiEndpoints.streamList(environmentId), data);
    },
    onSuccess: () => refreshList(queryClient, queryKeys.streamsRoot(environmentId)),
  });
}

function useInvalidateStream(environmentId: string | null) {
  const queryClient = useQueryClient();
  return (streamName: string) => Promise.all([
    refreshList(queryClient, queryKeys.streamsRoot(environmentId)),
    queryClient.invalidateQueries({ queryKey: queryKeys.streamDetail(environmentId, streamName) }),
    refreshList(queryClient, queryKeys.streamMessagesRoot(environmentId, streamName)),
  ]);
}

export function useUpdateStream(environmentId: string | null) {
  const invalidateStream = useInvalidateStream(environmentId);
  return useMutation({
    mutationFn: async ({ name, ...data }: UpdateStreamRequest & { name: string }) => {
      await apiClient.put(apiEndpoints.streamDetail(environmentId, name), data);
    },
    onSuccess: (_data, { name }) => invalidateStream(name),
  });
}

export function useDeleteStream(environmentId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      await apiClient.delete(apiEndpoints.streamDetail(environmentId, name), {
        headers: { 'X-Confirm': 'true' },
      });
    },
    onSuccess: (_data, name) => {
      queryClient.removeQueries({ queryKey: queryKeys.streamDetail(environmentId, name) });
      queryClient.removeQueries({ queryKey: queryKeys.streamMessagesRoot(environmentId, name) });
      queryClient.removeQueries({ queryKey: queryKeys.consumerDetail(environmentId, name).slice(0, -1) });
      return refreshList(queryClient, queryKeys.streamsRoot(environmentId));
    },
  });
}

export function usePurgeStream(environmentId: string | null) {
  const invalidateStream = useInvalidateStream(environmentId);
  return useMutation({
    mutationFn: async (name: string) => {
      await apiClient.post(`${apiEndpoints.streamDetail(environmentId, name)}/purge`, null, {
        headers: { 'X-Confirm': 'true' },
      });
    },
    onSuccess: (_data, streamName) => invalidateStream(streamName),
  });
}

export function useCreateConsumer(environmentId: string | null, streamName: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateConsumerRequest) => {
      await apiClient.post(apiEndpoints.consumerList(environmentId, streamName), data);
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.streamDetail(environmentId, streamName) }),
      refreshList(queryClient, queryKeys.streamsRoot(environmentId)),
    ]),
  });
}

export function useDeleteConsumer(environmentId: string | null, streamName: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (consumerName: string) => {
      await apiClient.delete(apiEndpoints.consumerDetail(environmentId, streamName, consumerName), {
        headers: { 'X-Confirm': 'true' },
      });
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.streamDetail(environmentId, streamName) }),
      refreshList(queryClient, queryKeys.streamsRoot(environmentId)),
    ]),
  });
}

export function useStreamMessages(environmentId: string | null, streamName: string | undefined, startSequence?: number, count?: number) {
  return useQuery({
    queryKey: queryKeys.streamMessages(environmentId, streamName, startSequence, count),
    queryFn: async ({ signal }) => {
      const params: Record<string, number> = {};
      if (startSequence != null) params.startSequence = startSequence;
      if (count != null) params.count = count;
      const response = await apiClient.get(apiEndpoints.streamMessages(environmentId, streamName), { params, signal });
      return response.data as StreamMessageItem[];
    },
    enabled: !!environmentId && !!streamName,
  });
}
