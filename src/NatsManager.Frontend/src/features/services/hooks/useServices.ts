import { useQuery, useMutation } from '@tanstack/react-query';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import type { ServiceInfo } from '../types';

async function fetchServices(environmentId: string | null) {
  const response = await apiClient.get<ServiceInfo[]>(`/environments/${environmentId}/services`);
  return response.data;
}

export function useServices(environmentId: string | null) {
  return useQuery({
    queryKey: queryKeys.services(environmentId),
    queryFn: () => fetchServices(environmentId),
    enabled: !!environmentId,
  });
}

export function useService(environmentId: string, serviceName: string, instanceId: string | null) {
  return useQuery({
    queryKey: queryKeys.serviceDetail(environmentId, serviceName, instanceId),
    queryFn: async () => {
      // The detail endpoint resolves by name only, while discovery lists individual instances.
      if (instanceId !== null) {
        const services = await fetchServices(environmentId);
        return services.find(service => service.id === instanceId && service.name === serviceName) ?? null;
      }
      const response = await apiClient.get(`/environments/${environmentId}/services/${encodeURIComponent(serviceName)}`);
      return response.data as ServiceInfo;
    },
    enabled: !!environmentId && !!serviceName,
  });
}

export function useTestService(environmentId: string | null) {
  return useMutation({
    mutationFn: async ({ serviceName, subject, payload }: { serviceName: string; subject: string; payload?: string }) => {
      const response = await apiClient.post<{ response: string }>(`/environments/${environmentId}/services/${encodeURIComponent(serviceName)}/test`, {
        subject,
        payload,
      });
      return response.data.response;
    },
  });
}
