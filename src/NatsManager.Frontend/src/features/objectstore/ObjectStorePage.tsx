import { useMediaQuery } from '@mantine/hooks';
import { WriteDestination } from '../../shared/WriteDestination';
import { WriteError } from '../../shared/WriteError';
import { IconTrash } from '@tabler/icons-react';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingState } from '../../shared/LoadingState';
import { LoadingRows } from '../../shared/LoadingRows';
import { ActionRow } from '../../shared/ActionRow';
import { ResourceLinkRow } from '../../shared/ResourceLinkRow';
import { ConfirmActionDialog } from '../../shared/ConfirmActionDialog';
import { EmptyState } from '../../shared/EmptyState';
import { useCanOperate } from '../../shared/useCanOperate';
import { LoadError } from '../../shared/LoadError';
import { apiEndpoints } from '../../api/endpoints';
import { useId, useState, useRef } from 'react';
import { Anchor, Breadcrumbs, Title, Text, Table, Card, Stack, Group, Button, TextInput, Modal, ActionIcon, NumberInput } from '@mantine/core';
import { useObjectBuckets, useObjects, useObjectInfo, useCreateObjectBucket, useDeleteObjectBucket, useUploadObject, useDeleteObject } from './hooks/useObjectStore';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { formatBytes, formatDateTime } from '../../shared/formatting';
import { isObjectPathSegment, validateNatsName, validateObjectName, validateUnlimitedInteger } from '../../shared/validation';

interface Deletion {
  environmentId: string;
  resourceName: string;
  message: string;
  onConfirm: () => Promise<unknown>;
}

function DeleteDialog({ deletion, title, onClose }: {
  readonly deletion: Deletion | null;
  readonly title: string;
  readonly onClose: () => void;
}) {
  return (
    <ConfirmActionDialog
      opened={!!deletion}
      title={title}
      environmentId={deletion?.environmentId}
      resourceName={deletion?.resourceName ?? ''}
      message={deletion?.message ?? ''}
      onConfirm={() => deletion?.onConfirm()}
      onClose={onClose}
    />
  );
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
  const canOperate = useCanOperate(selectedEnvironmentId);

  if (bucketName && !selectedEnvironmentId) return <Text>Select an environment to view this bucket.</Text>;

  if (bucketName && objectParam) {
    const objectName = objectNameFromPath(pathname);
    if (!isObjectPathSegment(objectName)) return <Text role="alert" c="red">Could not load object</Text>;
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to="/objectstore/buckets">Object Store</Anchor>
          <Anchor component={Link} to={`/objectstore/buckets/${bucketName}`}>{bucketName}</Anchor>
          <span>{objectName}</span>
        </Breadcrumbs>
        {canOperate ? (
          <ObjectDetail environmentId={selectedEnvironmentId} bucketName={bucketName} objectName={objectName} />
        ) : <Text>Viewing object details and downloading files requires operator access in this environment.</Text>}
      </Stack>
    );
  }
  if (bucketName) {
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to="/objectstore/buckets">Object Store</Anchor>
          <span>{bucketName}</span>
        </Breadcrumbs>
        <ObjectList key={String(canOperate)} canOperate={canOperate} environmentId={selectedEnvironmentId} bucketName={bucketName} />
      </Stack>
    );
  }
  return <BucketList key={String(canOperate)} canOperate={canOperate} environmentId={selectedEnvironmentId} />;
}

interface StoreAccess {
  readonly environmentId: string | null;
  readonly canOperate: boolean;
}

function BucketList({ environmentId, canOperate }: StoreAccess) {
  const compact = useMediaQuery('(max-width: 59em)');
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const { data, isLoading, error, refetch, dataUpdatedAt } = useObjectBuckets(environmentId);
  const createMutation = useCreateObjectBucket(environmentId);
  const deleteMutation = useDeleteObjectBucket();
  const destinationId = useId();
  const [createOpen, setCreateOpen] = useState(false);
  const [bucketNameInput, setBucketNameInput] = useState('');
  const [description, setDescription] = useState('');
  const [maxSize, setMaxSize] = useState<number | string>('');
  const bucketNameError = bucketNameInput.length > 0 ? validateNatsName(bucketNameInput, 'Bucket name', 255) : null;
  const maxSizeError = maxSize !== '' ? validateUnlimitedInteger(maxSize, 'Max Size', 1) : null;

  if (!environmentId) {
    return (
      <div>
        <Title order={1} size="h2">Object Store</Title>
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
        <Title order={1} size="h2">Object Store</Title>
        {canOperate && <Button onClick={() => setCreateOpen(true)}>Create Bucket</Button>}
      </Group>
      {!canOperate && <Text>Read-only access. Creating and deleting buckets requires operator access in this environment.</Text>}
      {canOperate && <DeleteDialog deletion={deletion} title="Delete Bucket" onClose={() => setDeletion(null)} />}
      {error && <LoadError resource="object buckets" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />}
      {!error && !isLoading && !buckets.length && <EmptyState message="No object buckets in this environment" />}
      {(isLoading || buckets.length > 0) && <ResourceTable minWidth={compact ? 0 : 540}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Bucket</Table.Th>
            {!compact && <><Table.Th>Objects</Table.Th><Table.Th>Total Size</Table.Th></>}
            {canOperate && <Table.Th w={compact ? 76 : 92}>Actions</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={(compact ? 1 : 3) + Number(canOperate)} />}
          {buckets.map((bucket) => (
            <ResourceLinkRow
              key={bucket.bucketName}
              name={bucket.bucketName}
              to={`/objectstore/buckets/${encodeURIComponent(bucket.bucketName)}`}
              summary={compact && (
                <Text size="sm" c="dimmed">{bucket.objectCount} {bucket.objectCount === 1 ? 'object' : 'objects'} · {formatBytes(bucket.totalSize)}</Text>
              )}
            >
              {!compact && <>
                <Table.Td>{bucket.objectCount}</Table.Td>
                <Table.Td>{formatBytes(bucket.totalSize)}</Table.Td>
              </>}
              {canOperate && <Table.Td>
                <ActionIcon
                  aria-label={`Delete bucket ${bucket.bucketName}`}
                  color="red"
                  variant="subtle"
                  disabled={deleteMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeletion({
                      environmentId,
                      resourceName: bucket.bucketName,
                      message: `Permanently delete bucket “${bucket.bucketName}” and ${bucket.objectCount.toLocaleString()} ${bucket.objectCount === 1 ? 'object' : 'objects'} (${formatBytes(bucket.totalSize)})?`,
                      onConfirm: () => deleteMutation.mutateAsync({ environmentId, bucketName: bucket.bucketName }),
                    });
                  }}
                ><IconTrash size={16} /></ActionIcon>
              </Table.Td>}
            </ResourceLinkRow>
          ))}
        </Table.Tbody>
      </ResourceTable>}

      <Modal opened={createOpen} onClose={() => {
        if (createMutation.isPending) return;
        if (createMutation.isError) createMutation.reset();
        setCreateOpen(false);
      }} title="Create Object Bucket">
        <Stack>
          <TextInput label="Bucket Name" value={bucketNameInput} onChange={(e) => setBucketNameInput(e.currentTarget.value)} error={bucketNameError ?? undefined} required />
          <TextInput label="Description" value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
          <NumberInput label="Max Size (bytes)" value={maxSize} onChange={setMaxSize} error={maxSizeError ?? undefined} />
          <WriteError error={createMutation.error} action="create object bucket" />
          <WriteDestination id={destinationId} environmentId={environmentId} />
          <Button aria-describedby={destinationId} onClick={handleCreate} loading={createMutation.isPending} disabled={!bucketNameInput || !!bucketNameError || !!maxSizeError}>Create</Button>
        </Stack>
      </Modal>
    </Stack>
  );
}

function ObjectList({ environmentId, bucketName, canOperate }: StoreAccess & { readonly bucketName: string }) {
  const compact = useMediaQuery('(max-width: 59em)');
  const navigate = useNavigate();
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const { data, isLoading, error, refetch, dataUpdatedAt } = useObjects(environmentId, bucketName);
  const uploadMutation = useUploadObject(environmentId, bucketName);
  const deleteMutation = useDeleteObject();
  const destinationId = useId();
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
        <Title order={1} size="h2">Bucket: {bucketName}</Title>
        <Group>
          {environmentId && <OpenRelationshipMapButton environmentId={environmentId} resourceId={bucketName} resourceType="ObjectBucket" />}
          {canOperate && <Button onClick={() => setUploadOpen(true)}>Upload Object</Button>}
        </Group>
      </Group>
      {!canOperate && <Text>Read-only access. Opening, uploading and deleting objects requires operator access in this environment.</Text>}
      {canOperate && <DeleteDialog deletion={deletion} title="Delete Object" onClose={() => setDeletion(null)} />}
      {error && <LoadError resource="objects" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} backTo="/objectstore/buckets" />}
      {!error && !isLoading && !objects.length && <EmptyState message="This bucket has no objects" />}
      {(isLoading || objects.length > 0) && <ResourceTable minWidth={compact ? 0 : 650}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            {!compact && <><Table.Th>Size</Table.Th><Table.Th>Type</Table.Th><Table.Th>Chunks</Table.Th></>}
            {canOperate && <Table.Th w={compact ? 76 : 92}>Actions</Table.Th>}
            {canOperate && <Table.Th w={40} aria-label="Details" />}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={(compact ? 1 : 4) + (canOperate ? 2 : 0)} />}
          {objects.map((objectInfo) => {
            const addressable = isObjectPathSegment(objectInfo.name);
            const cells = (
              <>
                <Table.Td>
                  <span className="resource-name">{objectInfo.name}</span>
                  {compact && <Text size="sm" c="dimmed">
                    {formatBytes(objectInfo.size)} · {objectInfo.contentType || 'unknown'} · {objectInfo.chunks} {objectInfo.chunks === 1 ? 'chunk' : 'chunks'}
                  </Text>}
                </Table.Td>
                {!compact && <>
                  <Table.Td>{formatBytes(objectInfo.size)}</Table.Td>
                  <Table.Td>{objectInfo.contentType || 'unknown'}</Table.Td>
                  <Table.Td>{objectInfo.chunks}</Table.Td>
                </>}
                {canOperate && <Table.Td>
                  <ActionIcon
                    aria-label={`Delete object ${objectInfo.name}`}
                    color="red"
                    variant="subtle"
                    disabled={!addressable || deleteMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!environmentId) return;
                      setDeletion({
                        environmentId,
                        resourceName: objectInfo.name,
                        message: `Permanently delete object “${objectInfo.name}” (${formatBytes(objectInfo.size)}) from bucket “${bucketName}”?`,
                        onConfirm: () => deleteMutation.mutateAsync({ environmentId, bucketName, objectName: objectInfo.name }),
                      });
                    }}
                  ><IconTrash size={16} /></ActionIcon>
                </Table.Td>}
              </>
            );
            if (!canOperate) return <Table.Tr key={objectInfo.name}>{cells}</Table.Tr>;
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
      </ResourceTable>}

      <Modal opened={uploadOpen} onClose={() => {
        if (uploadMutation.isPending) return;
        if (uploadMutation.isError) uploadMutation.reset();
        closeUpload();
      }} title="Upload Object">
        <Stack>
          <TextInput label="Object Name" value={objectNameInput} onChange={(e) => setObjectNameInput(e.currentTarget.value)} error={objectNameError ?? undefined} required />
          <input
            aria-label="Object file"
            type="file"
            style={{ maxWidth: '100%' }}
            ref={fileRef}
            onChange={(event) => setSelectedFile(event.currentTarget.files?.[0] ?? null)}
          />
          <Text size="sm" mih={22} role="status">{selectedFile && formatBytes(selectedFile.size)}</Text>
          <WriteError error={uploadMutation.error} action="upload object" conflict="Check whether the object already exists before uploading again." />
          <WriteDestination id={destinationId} environmentId={environmentId} resource={`Bucket ${bucketName}`} />
          <Button aria-describedby={destinationId} onClick={handleUpload} loading={uploadMutation.isPending} disabled={!objectNameInput || !!objectNameError || !selectedFile}>Upload</Button>
        </Stack>
      </Modal>
    </Stack>
  );
}

function ObjectDetail({ environmentId, bucketName, objectName }: { readonly environmentId: string | null; readonly bucketName: string; readonly objectName: string }) {
  const { data: objectInfo, isLoading, error, refetch } = useObjectInfo(environmentId, bucketName, objectName);

  if (isLoading) return <LoadingState view="object" />;
  if (!environmentId) return <Text c="dimmed">Select an environment to view this object.</Text>;
  if (!objectInfo || error) {
    return <LoadError resource="object" error={error} retry={refetch} backTo={`/objectstore/buckets/${bucketName}`} />;
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">{objectInfo.name}</Title>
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
