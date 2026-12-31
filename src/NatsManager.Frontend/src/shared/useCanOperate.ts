import { ROLES } from '../features/auth/roles';
import { useAuth } from '../features/auth/useAuth';

export function useCanOperate(environmentId: string | null): boolean {
  const { user, hasRole } = useAuth();
  return !!environmentId && (hasRole(ROLES.Administrator) || hasRole(ROLES.Operator)
    || !!user?.operatorEnvironmentIds?.includes(environmentId));
}
