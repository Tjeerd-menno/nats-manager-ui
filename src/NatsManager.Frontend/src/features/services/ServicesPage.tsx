import { isAxiosError } from 'axios';
import { useCanOperate } from '../../shared/useCanOperate';
import { LoadError } from '../../shared/LoadError';
import { useEnvironmentLabel } from '../../shared/useEnvironmentLabel';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingState } from '../../shared/LoadingState';
import { LoadingRows } from '../../shared/LoadingRows';
import { ActionRow } from '../../shared/ActionRow';
import { useId, useState } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { Anchor, Breadcrumbs, Title, Text, Table, Badge, Card, Stack, Group, Button, TextInput, Modal, Textarea, Code } from '@mantine/core';
import { useServices, useService, useTestService } from './hooks/useServices';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { validateNatsSubject } from '../../shared/validation';

export default function ServicesPage() {
  const { serviceName } = useParams();
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [params] = useSearchParams();
  const instanceId = params.get('instance');

  if (serviceName && selectedEnvironmentId) {
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to="/services">Services</Anchor>
          <Text>{serviceName}</Text>
        </Breadcrumbs>
        <ServiceDetail
          key={JSON.stringify([selectedEnvironmentId, serviceName, instanceId])}
          environmentId={selectedEnvironmentId}
          serviceName={serviceName}
          instanceId={instanceId}
        />
      </Stack>
    );
  }

  return <ServiceList environmentId={selectedEnvironmentId} />;
}

function formatCount(count: number | undefined) {
  return count?.toLocaleString() ?? '—';
}

function errorCount(count: number | undefined) {
  const value = formatCount(count);
  return count !== undefined && count > 0 ? <Badge color="red">{value}</Badge> : value;
}

function ServiceList({ environmentId }: { readonly environmentId: string | null }) {
  const navigate = useNavigate();
  const compact = useMediaQuery('(max-width: 68em)');
  const columns = compact ? 2 : 7;
  const { data: services, isLoading, error, refetch } = useServices(environmentId);

  if (!environmentId) {
    return (
      <div>
        <Title order={1} size="h2">Services</Title>
        <Text c="dimmed" mt="sm">Select an environment to view services.</Text>
      </div>
    );
  }

  if (error) return <LoadError resource="services" retry={refetch} error={error} />;

  return (
    <Stack>
      <Title order={1} size="h2">Services</Title>
      <ResourceTable minWidth={compact ? 0 : 780}>
        <Table.Thead>
          <Table.Tr>
            {compact ? <Table.Th>Service instance</Table.Th> : (
              <>
                <Table.Th>Name</Table.Th>
                <Table.Th>Instance</Table.Th>
                <Table.Th>Version</Table.Th>
                <Table.Th>Endpoints</Table.Th>
                <Table.Th>Requests</Table.Th>
                <Table.Th>Errors</Table.Th>
              </>
            )}
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={columns} />}
          {services?.map((svc) => (
            <ActionRow
              key={svc.id}
              label={`Open ${svc.name} instance ${svc.id}`}
              onActivate={() => navigate(`/services/${encodeURIComponent(svc.name)}?instance=${encodeURIComponent(svc.id)}`)}
            >
              {compact ? (
                <Table.Td>
                  <Text className="resource-name" fw={500}>{svc.name}</Text>
                  <Code>{svc.id}</Code>
                  <Text size="sm" c="dimmed" mt={4}>Version {svc.version} · Endpoints {svc.endpoints.length.toLocaleString()}</Text>
                  <Text size="sm">Requests {formatCount(svc.stats?.numRequests)} · Errors {errorCount(svc.stats?.numErrors)}</Text>
                </Table.Td>
              ) : (
                <>
                  <Table.Td>{svc.name}</Table.Td>
                  <Table.Td><Code>{svc.id}</Code></Table.Td>
                  <Table.Td>{svc.version}</Table.Td>
                  <Table.Td>{svc.endpoints.length.toLocaleString()}</Table.Td>
                  <Table.Td>{formatCount(svc.stats?.numRequests)}</Table.Td>
                  <Table.Td>{errorCount(svc.stats?.numErrors)}</Table.Td>
                </>
              )}
            </ActionRow>
          ))}
          {services?.length === 0 && (
            <Table.Tr><Table.Td colSpan={columns}><Text c="dimmed" ta="center">No services discovered</Text></Table.Td></Table.Tr>
          )}
        </Table.Tbody>
      </ResourceTable>
    </Stack>
  );
}

interface ServiceDetailProps {
  environmentId: string;
  serviceName: string;
  instanceId: string | null;
}

function ServiceDetail({ environmentId, serviceName, instanceId }: Readonly<ServiceDetailProps>) {
  const { data: service, isLoading, error, refetch } = useService(environmentId, serviceName, instanceId);
  const canOperate = useCanOperate(environmentId);
  const environment = useEnvironmentLabel(environmentId);
  const testMutation = useTestService(environmentId);
  const requestHint = useId();
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testSubject, setTestSubject] = useState('');
  const [testPayload, setTestPayload] = useState('');
  const subjectError = testSubject.length > 0 ? validateNatsSubject(testSubject, 'Subject') : null;

  if (isLoading) return <LoadingState view="service" />;

  if ((isAxiosError(error) && error.response?.status === 404) || (!error && service === null)) {
    return (
      <Stack gap="xs">
        <Title order={1} size="h2">{serviceName}</Title>
        <Text role="alert">{instanceId ? 'Service instance not found' : 'Service not found'}</Text>
        <Anchor component={Link} to="/services">View available services</Anchor>
      </Stack>
    );
  }
  if (error || !service) return <LoadError resource="service details" retry={refetch} error={error} />;

  const handleTest = () => {
    if (!canOperate || !testSubject || subjectError) return;
    testMutation.mutate({ serviceName, subject: testSubject, payload: testPayload || undefined });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">{service.name}</Title>
        <Group>
          <OpenRelationshipMapButton
            environmentId={environmentId}
            resourceId={serviceName}
            resourceType="Service"
          />
          {canOperate && <Button onClick={() => setTestModalOpen(true)}>Live service request</Button>}
        </Group>
      </Group>

      <Text c="dimmed">{service.description}</Text>

      <Card padding="lg" withBorder>
        <Group>
          <div>
            <Text size="sm" c="dimmed">Instance</Text>
            <Code>{service.id}</Code>
          </div>
          <div>
            <Text size="sm" c="dimmed">Version</Text>
            <span>{service.version}</span>
          </div>
          <div>
            <Text size="sm" c="dimmed">Total Requests</Text>
            <Text fw={700}>{formatCount(service.stats?.numRequests)}</Text>
          </div>
          <div>
            <Text size="sm" c="dimmed">Errors</Text>
            <Text fw={700} c={service.stats && service.stats.numErrors > 0 ? 'red' : undefined}>{formatCount(service.stats?.numErrors)}</Text>
          </div>
        </Group>
      </Card>

      <Title order={2} size="h4">Endpoints</Title>
      <Table striped style={{ overflowWrap: 'anywhere', tableLayout: 'fixed' }}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Subject</Table.Th>
            <Table.Th>Queue Group</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {service.endpoints.map((ep) => (
            <Table.Tr key={ep.name}>
              <Table.Td>{ep.name}</Table.Td>
              <Table.Td><Code>{ep.subject}</Code></Table.Td>
              <Table.Td>{ep.queueGroup || '—'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>

      <Modal opened={canOperate && testModalOpen} onClose={() => setTestModalOpen(false)} title="Live service request">
        <Stack>
          {service.endpoints.length > 0 && (
            <Group gap="xs">
              <Text size="sm">Use an endpoint</Text>
              {service.endpoints.map(endpoint => (
                <Button key={endpoint.name} variant="light" size="compact-sm" onClick={() => setTestSubject(endpoint.subject)}>
                  {endpoint.subject}
                </Button>
              ))}
            </Group>
          )}
          <TextInput label="Subject" value={testSubject} onChange={(e) => setTestSubject(e.currentTarget.value)} error={subjectError ?? undefined} required />
          <Textarea label="Payload" value={testPayload} onChange={(e) => setTestPayload(e.currentTarget.value)} minRows={3} />
          <Text id={requestHint} size="sm" style={{ overflowWrap: 'anywhere' }}>
            This sends a live request{testSubject && <> to <strong>{testSubject}</strong></>} in <strong>{environment}</strong>.
            Any instance subscribed to this subject may process the request and change data.
          </Text>
          <Button aria-describedby={requestHint} onClick={handleTest} loading={testMutation.isPending} disabled={!testSubject || !!subjectError}>
            Send live request
          </Button>
          {testMutation.data && (
            <div>
              <Text size="sm" fw={500}>Response:</Text>
              <Code block>{testMutation.data}</Code>
            </div>
          )}
          {testMutation.error && (
            <Text role="alert" c="red" size="sm">
              {testMutation.error.message} Check whether a handler ran before sending again.
            </Text>
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
