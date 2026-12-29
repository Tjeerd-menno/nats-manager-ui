import { IconTrash } from '@tabler/icons-react';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingState } from '../../shared/LoadingState';
import { LoadingRows } from '../../shared/LoadingRows';
import { ActionRow } from '../../shared/ActionRow';
import { modals } from '@mantine/modals';
import { isAxiosError } from 'axios';
import { apiEndpoints } from '../../api/endpoints';
import { useState, useRef } from 'react';
import { Title, Text, Table, Card, Stack, Group, Button, TextInput, Modal, ActionIcon, NumberInput } from '@mantine/core';
import { useObjectBuckets, useObjects, useObjectInfo, useCreateObjectBucket, useDeleteObjectBucket, useUploadObject, useDeleteObject } from './hooks/useObjectStore';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { formatBytes, formatDateTime } from '../../shared/formatting';
import { isObjectPathSegment, validateNatsName, validateObjectName, validateUnlimitedInteger } from '../../shared/validation';

function confirmDelete(message: string, onConfirm: () => void) {
  modals.openConfirmModal({
    title: 'Confirm deletion',
    children: <Text size="sm">{message} This action cannot be undone.</Text>,
    labels: { confirm: 'Delete', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    onConfirm,
  });
}

function objectNameFromPath(pathname: string) {
  // React Router turns even a literal "%2F" into "/" in params. Decode the raw segment once.
  const segment = pathname.split('/').findLast(Boolean);
  try {
    return decodeURIComponent(segment ?? '');
  } catch {
    return '';
  }
}

export default function ObjectStorePage() {
  const { bucketName, objectName: objectParam } = useParams();
  const { pathname } = useLocation();
  const { selectedEnvironmentId } = useEnvironmentContext();

  if (bucketName && objectParam) {
    const objectName = objectNameFromPath(pathname);
    if (!isObjectPathSegment(objectName)) return <Text role="alert" c="red">Could not load object</Text>;
    return <ObjectDetail environmentId={selectedEnvironmentId} bucketName={bucketName} objectName={objectName} />;
  }
  if (bucketName) {
    return <ObjectList environmentId={selectedEnvironmentId} bucketName={bucketName} />;
  }
  return <BucketList environmentId={selectedEnvironmentId} />;
}

function BucketList({ environmentId }: { readonly environmentId: string | null }) {
  const navigate = useNavigate();
  const { data, isLoading } = useObjectBuckets(environmentId);
  const createMutation = useCreateObjectBucket(environmentId);
  const deleteMutation = useDeleteObjectBucket();
  const [createOpen, setCreateOpen] = useState(false);
  const [bucketNameInput, setBucketNameInput] = useState('');
  const [description, setDescription] = useState('');
  const [maxSize, setMaxSize] = useState<number | string>('');
  const bucketNameError = bucketNameInput.length > 0 ? validateNatsName(bucketNameInput, 'Bucket name', 255) : null;
  const maxSizeError = maxSize !== '' ? validateUnlimitedInteger(maxSize, 'Max Size', 1) : null;

  if (!environmentId) {
    return (
      <div>
        <Title order={2}>Object Store</Title>
        <Text c="dimmed" mt="sm">Select an environment to view object store buckets.</Text>
      </div>
    );
  }

  const buckets = data?.items ?? [];

  const handleCreate = () => {
    if (!bucketNameInput || bucketNameError || maxSizeError) return;
    createMutation.mutate({
      bucketName: bucketNameInput,
      description: description || undefined,
      maxBucketSize: maxSize ? Number(maxSize) : undefined,
    }, { onSuccess: () => { setCreateOpen(false); setBucketNameInput(''); setDescription(''); setMaxSize(''); } });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Object Store</Title>
        <Button onClick={() => setCreateOpen(true)}>Create Bucket</Button>
      </Group>
      <ResourceTable minWidth={540}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Bucket</Table.Th>
            <Table.Th>Objects</Table.Th>
            <Table.Th>Total Size</Table.Th>
            <Table.Th w={92}>Actions</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={5} />}
          {buckets.map((bucket) => (
            <ActionRow key={bucket.bucketName} label={`Open ${bucket.bucketName}`} onActivate={() => navigate(`/objectstore/buckets/${bucket.bucketName}`)}>
              <Table.Td>{bucket.bucketName}</Table.Td>
              <Table.Td>{bucket.objectCount}</Table.Td>
              <Table.Td>{formatBytes(bucket.totalSize)}</Table.Td>
              <Table.Td>
                <ActionIcon
                  aria-label={`Delete bucket ${bucket.bucketName}`}
                  color="red"
                  variant="subtle"
                  disabled={deleteMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation();
                    confirmDelete(
                      `Delete bucket "${bucket.bucketName}" and all its objects in environment ${environmentId}?`,
                      () => deleteMutation.mutate({ environmentId, bucketName: bucket.bucketName }),
                    );
                  }}
                ><IconTrash size={16} /></ActionIcon>
              </Table.Td>
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>

      <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title="Create Object Bucket">
        <Stack>
          <TextInput label="Bucket Name" value={bucketNameInput} onChange={(e) => setBucketNameInput(e.currentTarget.value)} error={bucketNameError ?? undefined} required />
          <TextInput label="Description" value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
          <NumberInput label="Max Size (bytes)" value={maxSize} onChange={setMaxSize} error={maxSizeError ?? undefined} />
          <Button onClick={handleCreate} loading={createMutation.isPending} disabled={!bucketNameInput || !!bucketNameError || !!maxSizeError}>Create</Button>
        </Stack>
      </Modal>
    </Stack>
  );
}

function ObjectList({ environmentId, bucketName }: { readonly environmentId: string | null; readonly bucketName: string }) {
  const navigate = useNavigate();
  const { data, isLoading } = useObjects(environmentId, bucketName);
  const uploadMutation = useUploadObject(environmentId, bucketName);
  const deleteMutation = useDeleteObject();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [objectNameInput, setObjectNameInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const objectNameError = objectNameInput.length > 0 ? validateObjectName(objectNameInput) : null;

  const objects = data?.items ?? [];

  const closeUpload = () => {
    setUploadOpen(false);
    setObjectNameInput('');
    setSelectedFile(null);
  };

  const handleUpload = () => {
    const file = fileRef.current?.files?.[0];
    if (!file || !objectNameInput || objectNameError) return;
    uploadMutation.mutate({ objectName: objectNameInput, file }, {
      onSuccess: closeUpload,
    });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Bucket: {bucketName}</Title>
        <Group>
          {environmentId && <OpenRelationshipMapButton environmentId={environmentId} resourceId={bucketName} resourceType="ObjectBucket" />}
          <Button onClick={() => setUploadOpen(true)}>Upload Object</Button>
        </Group>
      </Group>
      <ResourceTable minWidth={650}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Size</Table.Th>
            <Table.Th>Type</Table.Th>
            <Table.Th>Chunks</Table.Th>
            <Table.Th w={92}>Actions</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={6} />}
          {objects.map((objectInfo) => {
            const addressable = isObjectPathSegment(objectInfo.name);
            const cells = (
              <>
                <Table.Td>{objectInfo.name}</Table.Td>
                <Table.Td>{formatBytes(objectInfo.size)}</Table.Td>
                <Table.Td>{objectInfo.contentType || 'unknown'}</Table.Td>
                <Table.Td>{objectInfo.chunks}</Table.Td>
                <Table.Td>
                  <ActionIcon
                    aria-label={`Delete object ${objectInfo.name}`}
                    color="red"
                    variant="subtle"
                    disabled={!addressable || deleteMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!environmentId) return;
                      confirmDelete(
                        `Delete object "${objectInfo.name}" from bucket "${bucketName}" in environment ${environmentId}?`,
                        () => deleteMutation.mutate({ environmentId, bucketName, objectName: objectInfo.name }),
                      );
                    }}
                  ><IconTrash size={16} /></ActionIcon>
                </Table.Td>
              </>
            );
            return addressable ? (
              <ActionRow
                key={objectInfo.name}
                label={`Open ${objectInfo.name}`}
                onActivate={() => navigate(`/objectstore/buckets/${bucketName}/objects/${encodeURIComponent(objectInfo.name)}`)}
              >
                {cells}
              </ActionRow>
            ) : (
              <Table.Tr key={objectInfo.name} h={43} title="This object name cannot be addressed by the API">
                {cells}
                <Table.Td />
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </ResourceTable>

      <Modal opened={uploadOpen} onClose={closeUpload} title="Upload Object">
        <Stack>
          <TextInput label="Object Name" value={objectNameInput} onChange={(e) => setObjectNameInput(e.currentTarget.value)} error={objectNameError ?? undefined} required />
          <input
            aria-label="Object file"
            type="file"
            ref={fileRef}
            onChange={(event) => setSelectedFile(event.currentTarget.files?.[0] ?? null)}
          />
          <Text size="sm" mih={22} role="status">{selectedFile && formatBytes(selectedFile.size)}</Text>
          <Button onClick={handleUpload} loading={uploadMutation.isPending} disabled={!objectNameInput || !!objectNameError || !selectedFile}>Upload</Button>
        </Stack>
      </Modal>
    </Stack>
  );
}

function ObjectDetail({ environmentId, bucketName, objectName }: { readonly environmentId: string | null; readonly bucketName: string; readonly objectName: string }) {
  const { data: objectInfo, isLoading, error } = useObjectInfo(environmentId, bucketName, objectName);

  if (isLoading) return <LoadingState view="object" />;
  if (!environmentId) return <Text c="dimmed">Select an environment to view this object.</Text>;
  if (!objectInfo || error) {
    const missing = isAxiosError(error) && error.response?.status === 404;
    return <Text role="alert" c="red">{missing ? 'Object not found' : 'Could not load object'}</Text>;
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{objectInfo.name}</Title>
        <Group>
          <OpenRelationshipMapButton environmentId={environmentId} resourceId={`${bucketName}/${objectName}`} resourceType="ObjectStoreObject" />
          <Button
            component="a"
            href={`/api${apiEndpoints.objectInfo(environmentId, bucketName, objectName)}/download`}
            download={objectName}
          >
            Download ({formatBytes(objectInfo.size)})
          </Button>
        </Group>
      </Group>
      <Card shadow="sm" padding="lg" radius="md" withBorder>
        <Group>
          <div><Text size="sm" c="dimmed">Size</Text><Text fw={700}>{formatBytes(objectInfo.size)}</Text></div>
          <div><Text size="sm" c="dimmed">Content Type</Text><Text fw={700}>{objectInfo.contentType || 'N/A'}</Text></div>
          <div><Text size="sm" c="dimmed">Chunks</Text><Text fw={700}>{objectInfo.chunks}</Text></div>
          {objectInfo.digest && <div><Text size="sm" c="dimmed">Digest</Text><Text fw={700} size="xs">{objectInfo.digest}</Text></div>}
          {objectInfo.lastModified && <div><Text size="sm" c="dimmed">Modified</Text><Text fw={700}>{formatDateTime(objectInfo.lastModified)}</Text></div>}
        </Group>
      </Card>
      {objectInfo.description && <Text c="dimmed">{objectInfo.description}</Text>}
    </Stack>
  );
}
