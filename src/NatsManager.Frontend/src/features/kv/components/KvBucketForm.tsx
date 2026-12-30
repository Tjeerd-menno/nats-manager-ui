import { useId } from 'react';
import { WriteDestination } from '../../../shared/WriteDestination';
import { WriteError } from '../../../shared/WriteError';
import { Modal, TextInput, NumberInput, Stack, Button, Group } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useCreateKvBucket } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { validateInteger, validateNatsName, validateNonNegativeInteger, validateUnlimitedInteger } from '../../../shared/validation';

interface KvBucketFormProps {
  opened: boolean;
  onClose: () => void;
}

export function KvBucketForm({ opened, onClose }: Readonly<KvBucketFormProps>) {
  const destinationId = useId();
  const { selectedEnvironmentId } = useEnvironmentContext();
  const createBucket = useCreateKvBucket(selectedEnvironmentId);

  const form = useForm({
    initialValues: {
      bucketName: '',
      history: 1,
      maxBytes: -1,
      maxValueSize: -1,
      ttl: 0,
    },
    validate: {
      bucketName: (v) => validateNatsName(v, 'Bucket name'),
      history: (v) => validateInteger(v, 'History', 1, 64),
      maxBytes: (v) => validateUnlimitedInteger(v, 'Max Bytes', 1),
      maxValueSize: (v) => validateUnlimitedInteger(v, 'Max Value Size', 1),
      ttl: (v) => validateNonNegativeInteger(v, 'TTL'),
    },
  });

  const close = () => {
    if (createBucket.isPending) return;
    if (createBucket.isError) createBucket.reset();
    onClose();
  };

  const handleSubmit = form.onSubmit((values) => {
    if (createBucket.isPending) return;
    createBucket.mutate(
      {
        bucketName: values.bucketName,
        history: values.history,
        maxBytes: values.maxBytes > 0 ? values.maxBytes : undefined,
        maxValueSize: values.maxValueSize > 0 ? values.maxValueSize : undefined,
        ttl: values.ttl > 0 ? values.ttl : undefined,
      },
      {
        onSuccess: () => {
          form.reset();
          onClose();
        },
      },
    );
  });

  return (
    <Modal opened={opened} onClose={close} title="Create KV Bucket">
      <form onSubmit={handleSubmit}>
        <Stack>
          <TextInput label="Bucket Name" required description="Letters, numbers, dots, hyphens, and underscores only" {...form.getInputProps('bucketName')} />
          <NumberInput label="History" description="1–64 entries per key" min={1} max={64} {...form.getInputProps('history')} />
          <NumberInput label="Max Bytes" description="-1 for unlimited" {...form.getInputProps('maxBytes')} />
          <NumberInput label="Max Value Size" description="-1 for unlimited" {...form.getInputProps('maxValueSize')} />
          <NumberInput label="TTL (seconds)" description="0 for no TTL" min={0} {...form.getInputProps('ttl')} />
          <WriteError error={createBucket.error} action="create KV bucket" />
          <WriteDestination id={destinationId} environmentId={selectedEnvironmentId} />
          <Group justify="flex-end">
            <Button variant="default" onClick={close} disabled={createBucket.isPending}>Cancel</Button>
            <Button type="submit" aria-describedby={destinationId} loading={createBucket.isPending}>Create</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
