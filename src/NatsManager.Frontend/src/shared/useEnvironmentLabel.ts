import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import type { EnvironmentDetail } from '../features/environments/types';
import { useEnvironmentChoices } from '../features/environments/hooks/useEnvironmentChoices';

export function useEnvironmentLabel(id: string | null): string {
  const client = useQueryClient();
  const environment = useEnvironmentChoices([id]).find(item => item.id === id)
    ?? client.getQueryData<EnvironmentDetail>(queryKeys.environmentDetail(id ?? undefined));
  if (!environment) return id ?? 'No environment selected';
  return environment.isProduction ? environment.name + ' (Production)' : environment.name;
}
