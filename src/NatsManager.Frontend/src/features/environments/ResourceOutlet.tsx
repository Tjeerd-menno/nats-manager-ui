import { Link, Outlet, useLocation } from 'react-router-dom';
import { resourceScope, useEnvironmentContext } from './EnvironmentContext';
import { useEnvironment } from './hooks/useEnvironments';
import { LoadingState } from '../../shared/LoadingState';
import { LoadError } from '../../shared/LoadError';

export function ResourceOutlet() {
  const { pathname, search } = useLocation();
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { detail, invalid } = resourceScope(pathname, search);
  if (!detail) return <Outlet />;
  if (invalid) {
    return <div role="alert">Invalid environment link. <Link to="/dashboard">Return to dashboard</Link></div>;
  }
  if (!selectedEnvironmentId) return <p>Select an environment to view this resource.</p>;
  return <VerifiedResource environmentId={selectedEnvironmentId} />;
}

function VerifiedResource({ environmentId }: { readonly environmentId: string }) {
  const { data, isLoading, error, refetch } = useEnvironment(environmentId);
  if (isLoading) return <LoadingState view="environment" />;
  if (error || data?.id !== environmentId || !data.name) {
    return <LoadError resource="the linked environment" error={error} retry={refetch} backTo="/environments" />;
  }
  return <Outlet />;
}
