import type { ReactNode } from 'react';
import { Center, Loader, Stack, Text, Title } from '@mantine/core';
import { createPath, Navigate, useLocation } from 'react-router-dom';
import type { Role } from './roles';
import { useAuth } from './useAuth';

interface ProtectedRouteProps {
  children: ReactNode;
  requiredRoles?: readonly Role[];
}

export function ProtectedRoute({ children, requiredRoles }: Readonly<ProtectedRouteProps>) {
  const location = useLocation();
  const { isAuthenticated, isLoading, hasRole } = useAuth();

  if (isLoading) {
    return (
      <Center h="100vh">
        <Loader size="lg" />
      </Center>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={`/login?returnUrl=${encodeURIComponent(createPath(location))}`} replace />;
  }

  if (requiredRoles && !requiredRoles.some((role) => hasRole(role))) {
    return (
      <Center h="100vh">
        <Stack gap="xs" align="center">
          <Title order={1} size="h2">Access denied</Title>
          <Text c="dimmed">Your account does not have permission to view this page.</Text>
        </Stack>
      </Center>
    );
  }

  return <>{children}</>;
}
