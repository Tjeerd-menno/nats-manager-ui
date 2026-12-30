import { lazy, Suspense, useState } from 'react';
import { Stack, Title, Group, Tabs, Text, Alert, Center, Loader } from '@mantine/core';
import { IconNetwork, IconAlertTriangle } from '@tabler/icons-react';
import { useParams } from 'react-router-dom';
import { useClusterOverview } from './hooks/useClusterOverview';
import { ClusterOverviewCard } from './components/ClusterOverviewCard';
import { ClusterWarningList } from './components/ClusterWarningList';
import { ClusterUnavailableState } from './components/ClusterUnavailableState';
import { ClusterServerList } from './components/ClusterServerList';
import { LoadingState } from '../../../shared/LoadingState';
import { EmptyState } from '../../../shared/EmptyState';
import { useEnvironmentLabel } from '../../../shared/useEnvironmentLabel';

const ClusterTopologyGraph = lazy(() => import('./ClusterTopologyGraph'));

function ClusterEnvironment({ id }: { readonly id: string }) {
  const label = useEnvironmentLabel(id);
  return (
    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
      {label}
      {label !== id && <Text span c="dimmed" size="xs"> · {id}</Text>}
    </Text>
  );
}

export default function ClusterObservabilityPage() {
  const { envId } = useParams<{ envId: string }>();
  const [activeTab, setActiveTab] = useState<string | null>('servers');
  const { data, isLoading, isError, error, refetch } = useClusterOverview(envId ?? null);

  if (!envId) {
    return (
      <Stack>
        <Title order={1} size="h2">Cluster Observability</Title>
        <EmptyState message="No environment selected." icon={IconNetwork} />
      </Stack>
    );
  }

  if (isLoading) {
    return <LoadingState view="cluster" message="Loading cluster overview…" />;
  }

  if (isError) {
    const message = error instanceof Error ? error.message : 'Failed to load cluster data.';
    return (
      <Stack>
        <Title order={1} size="h2">Cluster Observability</Title>
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Error">
          {message}
        </Alert>
        <ClusterUnavailableState
          message="Unable to retrieve cluster observability data."
          onRetry={() => void refetch()}
        />
      </Stack>
    );
  }

  if (!data || data.status === 'Unavailable') {
    return (
      <Stack>
        <Title order={1} size="h2">Cluster Observability</Title>
        <ClusterUnavailableState
          message="Cluster observability data is currently unavailable for this environment."
          onRetry={() => void refetch()}
        />
      </Stack>
    );
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">Cluster Observability</Title>
        <ClusterEnvironment id={envId} />
      </Group>

      <ClusterOverviewCard observation={data} />

      {data.warnings.length > 0 && (
        <ClusterWarningList warnings={data.warnings} />
      )}

      <Tabs value={activeTab} onChange={setActiveTab} keepMounted={false}>
        <Tabs.List aria-label="Cluster views">
          <Tabs.Tab value="servers">Servers</Tabs.Tab>
          <Tabs.Tab value="topology">Topology</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="servers" pt="md">
          <ClusterServerList envId={envId} />
        </Tabs.Panel>

        <Tabs.Panel value="topology" pt="md">
          {data.topology.length === 0 ? (
            <Text c="dimmed" ta="center" py="xl">
              No topology relationships available for this environment.
            </Text>
          ) : (
            <Suspense
              fallback={
                <Center py="xl">
                  <Loader size="sm" role="status" aria-label="Loading topology" />
                </Center>
              }
            >
              <ClusterTopologyGraph relationships={data.topology} />
            </Suspense>
          )}
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
