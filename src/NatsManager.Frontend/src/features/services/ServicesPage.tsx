import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingState } from '../../shared/LoadingState';
import { LoadingRows } from '../../shared/LoadingRows';
import { ActionRow } from '../../shared/ActionRow';
import { useState } from 'react';
import { Title, Text, Table, Badge, Card, Stack, Group, Button, TextInput, Modal, Textarea, Code } from '@mantine/core';
import { useServices, useService, useTestService } from './hooks/useServices';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { useParams, useNavigate } from 'react-router-dom';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { validateNatsSubject } from '../../shared/validation';

export default function ServicesPage() {
  const { serviceName } = useParams();
  const { selectedEnvironmentId } = useEnvironmentContext();

  if (serviceName) {
    return <ServiceDetail environmentId={selectedEnvironmentId} serviceName={serviceName} />;
  }

  return <ServiceList environmentId={selectedEnvironmentId} />;
}

function errorCount(count: number | undefined) {
  if (count === undefined) return '—';
  return count > 0 ? <Badge color="red">{count}</Badge> : 0;
}

function ServiceList({ environmentId }: { readonly environmentId: string | null }) {
  const navigate = useNavigate();
  const { data: services, isLoading } = useServices(environmentId);

  if (!environmentId) {
    return (
      <div>
        <Title order={2}>Services</Title>
        <Text c="dimmed" mt="sm">Select an environment to view services.</Text>
      </div>
    );
  }

  return (
    <Stack>
      <Title order={2}>Services</Title>
      <ResourceTable minWidth={780}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Instance</Table.Th>
            <Table.Th>Version</Table.Th>
            <Table.Th>Endpoints</Table.Th>
            <Table.Th>Requests</Table.Th>
            <Table.Th>Errors</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={7} />}
          {services?.map((svc) => (
            <ActionRow key={svc.id} label={`Open ${svc.name}`} onActivate={() => navigate(`/services/${svc.name}`)}>
              <Table.Td>{svc.name}</Table.Td>
              <Table.Td><Code>{svc.id}</Code></Table.Td>
              <Table.Td>{svc.version}</Table.Td>
              <Table.Td>{svc.endpoints.length}</Table.Td>
              <Table.Td>{svc.stats?.numRequests ?? '—'}</Table.Td>
              <Table.Td>{errorCount(svc.stats?.numErrors)}</Table.Td>
            </ActionRow>
          ))}
          {services?.length === 0 && (
            <Table.Tr><Table.Td colSpan={7}><Text c="dimmed" ta="center">No services discovered</Text></Table.Td></Table.Tr>
          )}
        </Table.Tbody>
      </ResourceTable>
    </Stack>
  );
}

function ServiceDetail({ environmentId, serviceName }: { readonly environmentId: string | null; readonly serviceName: string }) {
  const { data: service, isLoading } = useService(environmentId, serviceName);
  const testMutation = useTestService(environmentId);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testSubject, setTestSubject] = useState('');
  const [testPayload, setTestPayload] = useState('');
  const subjectError = testSubject.length > 0 ? validateNatsSubject(testSubject, 'Subject') : null;

  if (isLoading) return <LoadingState view="service" />;

  if (!service) {
    return <Text c="red">Service not found</Text>;
  }

  const handleTest = () => {
    if (!testSubject || subjectError) return;
    testMutation.mutate({ serviceName, subject: testSubject, payload: testPayload || undefined });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{service.name}</Title>
        <Group>
          {environmentId && (
            <OpenRelationshipMapButton
              environmentId={environmentId}
              resourceId={serviceName}
              resourceType="Service"
            />
          )}
          <Button onClick={() => setTestModalOpen(true)}>Test Request</Button>
        </Group>
      </Group>

      <Text c="dimmed">{service.description}</Text>

      <Card shadow="sm" padding="lg" radius="md" withBorder>
        <Group>
          <div>
            <Text size="sm" c="dimmed">Version</Text>
            <span>{service.version}</span>
          </div>
          <div>
            <Text size="sm" c="dimmed">Total Requests</Text>
            <Text fw={700}>{service.stats?.numRequests ?? '—'}</Text>
          </div>
          <div>
            <Text size="sm" c="dimmed">Errors</Text>
            <Text fw={700} c={service.stats && service.stats.numErrors > 0 ? 'red' : undefined}>{service.stats?.numErrors ?? '—'}</Text>
          </div>
        </Group>
      </Card>

      <Title order={4}>Endpoints</Title>
      <Table striped>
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

      <Modal opened={testModalOpen} onClose={() => setTestModalOpen(false)} title="Test Service Request">
        <Stack>
          <TextInput label="Subject" value={testSubject} onChange={(e) => setTestSubject(e.currentTarget.value)} error={subjectError ?? undefined} required />
          <Textarea label="Payload" value={testPayload} onChange={(e) => setTestPayload(e.currentTarget.value)} minRows={3} />
          <Button onClick={handleTest} loading={testMutation.isPending} disabled={!testSubject || !!subjectError}>Send</Button>
          {testMutation.data && (
            <div>
              <Text size="sm" fw={500}>Response:</Text>
              <Code block>{testMutation.data}</Code>
            </div>
          )}
          {testMutation.error && (
            <Text c="red" size="sm">Error: {(testMutation.error as Error).message}</Text>
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
