import { useAuth } from '../features/auth/useAuth';

export function useCanOperate(environmentId: string | null): boolean {
  const { user, hasRole } = useAuth();
  return !!environmentId && (hasRole('Administrator') || hasRole('Operator')
    || !!user?.operatorEnvironmentIds?.includes(environmentId));
}
