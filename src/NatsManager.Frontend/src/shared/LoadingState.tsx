import { Card, Grid, Group, SimpleGrid, Skeleton, Stack, Table, Title, VisuallyHidden } from '@mantine/core';
import { ResourceTable } from './ResourceTable';
import { LoadingRows } from './LoadingRows';

const lists = {
  environments: ['Environments', 7],
  streams: ['JetStream Streams', 7],
  buckets: ['Key-Value Store', 7],
  objectBuckets: ['Object Store', 5],
  objects: ['', 6],
  services: ['Services', 7],
  audit: ['Audit Log', 6],
  users: ['Users', 6],
} as const;

type View = keyof typeof lists | 'dashboard' | 'core' | 'environment' | 'stream' | 'consumer' |
  'bucket' | 'key' | 'service' | 'object' | 'monitoring' | 'cluster' | 'relationships';

const headings: Partial<Record<View, string>> = {
  dashboard: 'Dashboard', core: 'Core NATS', monitoring: 'Monitoring',
  cluster: 'Cluster Observability', relationships: 'Relationship Map',
};

function Fields({ count, lines = 2 }: { count: number; lines?: number }) {
  return Array.from({ length: count }, (_, index) => (
    <Stack key={index} gap={10}>
      <Skeleton height={14} width="45%" />
      <Skeleton height={20} width="65%" />
      {lines === 3 && <Skeleton height={14} width="55%" />}
    </Stack>
  ));
}

function TablePlaceholder({ columns }: { readonly columns: number }) {
  return (
    <ResourceTable minWidth={0}>
      <Table.Thead>
        <Table.Tr h={38}>
          {Array.from({ length: columns }, (_, index) => (
            <Table.Th key={index}><Skeleton height={14} width="55%" /></Table.Th>
          ))}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody><LoadingRows columns={columns} message="" /></Table.Tbody>
    </ResourceTable>
  );
}

function MetricsPlaceholder({ core }: { readonly core: boolean }) {
  const count = core ? 5 : 4;
  return (
    <>
      <Card withBorder mih={118}>
        <SimpleGrid
          className={core ? 'core-metrics' : undefined}
          cols={{ base: core ? 2 : 1, sm: 2, lg: count }}
        >
          <Fields count={count} lines={3} />
        </SimpleGrid>
      </Card>
      {core && (
        <Card withBorder padding="lg">
          <Title order={4} mb="sm">Active Subjects</Title>
          <Stack gap="sm" h={302}><Skeleton height={36} /><TablePlaceholder columns={2} /></Stack>
        </Card>
      )}
    </>
  );
}

function Content({ view }: { readonly view: View }) {
  if (view in lists) {
    const [, columns] = lists[view as keyof typeof lists];
    return (
      <>
        {['environments', 'streams', 'buckets', 'audit'].includes(view) && <Skeleton h={36} maw={400} />}
        <TablePlaceholder columns={columns} />
      </>
    );
  }
  switch (view) {
    case 'monitoring':
      return ['Connections', 'Message Rates', 'Byte Rates'].map(label => (
        <Stack key={label}><Title order={4}>{label}</Title><Skeleton height={200} /></Stack>
      ));
    case 'relationships':
      return (
        <Grid>
          <Grid.Col span={{ base: 12, md: 8 }}><Skeleton h={{ base: 'clamp(220px, 42svh, 420px)', md: 520 }} /></Grid.Col>
          <Grid.Col span={{ base: 12, md: 4 }}><Stack><Fields count={3} /></Stack></Grid.Col>
        </Grid>
      );
    case 'dashboard':
    case 'core':
      return <MetricsPlaceholder core={view === 'core'} />;
    case 'cluster':
      return (
        <>
          <Card withBorder padding="lg">
            <Stack>
              <Skeleton height={28} width={175} />
              <SimpleGrid cols={{ base: 2, sm: 3, md: 6 }}><Fields count={6} /></SimpleGrid>
              <Skeleton height={16} width={210} />
            </Stack>
          </Card>
          <Skeleton mt="md" height={36} width={220} />
          <Skeleton height={36} maw={320} />
          <TablePlaceholder columns={10} />
        </>
      );
    case 'key':
      return (
        <>
          <Card withBorder>
            <Stack gap="xs">
              {Array.from({ length: 4 }, (_, index) => (
                <Group key={index}><Skeleton height={22} width={120} /><Skeleton height={22} width="30%" /></Group>
              ))}
            </Stack>
          </Card>
          <Stack gap="xs"><Title order={5}>Value</Title><Skeleton height={38} /></Stack>
          <Stack gap="xs"><Title order={5}>History</Title><TablePlaceholder columns={4} /></Stack>
        </>
      );
    case 'service':
    case 'object': {
      const count = view === 'service' ? 3 : 5;
      return (
        <>
          <Card withBorder><SimpleGrid cols={count}><Fields count={count} /></SimpleGrid></Card>
          {view === 'service' && <><Title order={4}>Endpoints</Title><TablePlaceholder columns={3} /></>}
        </>
      );
    }
    case 'environment':
    case 'bucket':
    case 'consumer':
    case 'stream': {
      const detailColumns = { base: 1, sm: 2, md: view === 'environment' ? 2 : 4 };
      return (
        <>
          <SimpleGrid cols={view === 'bucket' ? 4 : detailColumns}>
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index} withBorder p={view === 'bucket' ? 'sm' : 'md'}><Fields count={1} /></Card>
            ))}
          </SimpleGrid>
          {view === 'bucket' && <><Skeleton height={36} maw={400} /><TablePlaceholder columns={6} /></>}
          {(view === 'stream' || view === 'consumer') && (
            <Card withBorder>
              <Title order={4} mb="sm">Configuration</Title>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                {Array.from({ length: view === 'stream' ? 6 : 4 }, (_, index) => (
                  <Skeleton key={index} height={22} width="70%" />
                ))}
              </SimpleGrid>
            </Card>
          )}
          {view === 'stream' && <><Skeleton height={30} width={180} maw="100%" /><TablePlaceholder columns={8} /></>}
          {view === 'consumer' && <Card withBorder><Title order={4} mb="sm">State</Title><Skeleton height={22} /></Card>}
        </>
      );
    }
  }
}

export function LoadingState({ view, message = 'Loading…', route = false }: { readonly view: View; readonly message?: string; readonly route?: boolean }) {
  const title = view in lists ? lists[view as keyof typeof lists][0] : headings[view];
  return (
    <>
      <VisuallyHidden role="status">{message}</VisuallyHidden>
      <Stack aria-hidden="true">
        {route && ['stream', 'consumer', 'bucket', 'key'].includes(view) && <Skeleton height={25} width="30%" />}
        <Group justify="space-between">
          {title ? <Title order={2}>{title}</Title> : <Skeleton height={32} width="30%" />}
          {!['dashboard', 'services', 'streams', 'buckets', 'environments', 'audit'].includes(view) && <Skeleton height={36} width="20%" />}
        </Group>
        <Content view={view} />
      </Stack>
    </>
  );
}
