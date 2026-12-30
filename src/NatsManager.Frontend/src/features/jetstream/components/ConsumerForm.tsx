import { useId } from 'react';
import { WriteDestination } from '../../../shared/WriteDestination';
import { WriteError } from '../../../shared/WriteError';
import { Modal, TextInput, Select, NumberInput, Button, Group, Stack } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useCreateConsumer } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { validateNatsName, validateOptionalNatsSubject, validateUnlimitedInteger } from '../../../shared/validation';

interface ConsumerFormProps {
  opened: boolean;
  onClose: () => void;
  streamName: string;
}

interface FormValues {
  name: string;
  description: string;
  deliverPolicy: string;
  ackPolicy: string;
  filterSubject: string;
  maxDeliver: number;
}

const deliverPolicyOptions = [
  { value: 'All', label: 'All' },
  { value: 'Last', label: 'Last' },
  { value: 'New', label: 'New' },
  { value: 'LastPerSubject', label: 'Last Per Subject' },
];

const ackPolicyOptions = [
  { value: 'Explicit', label: 'Explicit' },
  { value: 'None', label: 'None' },
  { value: 'All', label: 'All' },
];

export function ConsumerForm({ opened, onClose, streamName }: Readonly<ConsumerFormProps>) {
  const destinationId = useId();
  const { selectedEnvironmentId } = useEnvironmentContext();
  const createMutation = useCreateConsumer(selectedEnvironmentId, streamName);

  const form = useForm<FormValues>({
    initialValues: {
      name: '',
      description: '',
      deliverPolicy: 'All',
      ackPolicy: 'Explicit',
      filterSubject: '',
      maxDeliver: -1,
    },
    validate: {
      name: (value) => validateNatsName(value, 'Consumer name'),
      filterSubject: (value) => validateOptionalNatsSubject(value, 'Filter subject'),
      maxDeliver: (value) => validateUnlimitedInteger(value, 'Max Deliver', 1),
    },
  });

  const close = () => {
    if (createMutation.isPending) return;
    if (createMutation.isError) createMutation.reset();
    onClose();
  };

  const handleSubmit = form.onSubmit((values) => {
    if (createMutation.isPending) return;
    createMutation.mutate({
      name: values.name,
      description: values.description || undefined,
      deliverPolicy: values.deliverPolicy,
      ackPolicy: values.ackPolicy,
      filterSubject: values.filterSubject || undefined,
      maxDeliver: values.maxDeliver,
    }, { onSuccess: () => { form.reset(); onClose(); } });
  });

  return (
    <Modal
      opened={opened}
      onClose={close}
      title="Create Consumer"
      size="lg"
    >
      <form onSubmit={handleSubmit}>
        <Stack>
          <TextInput
            label="Name"
            placeholder="my-consumer"
            required
            description="Letters, numbers, dots, hyphens, and underscores only"
            {...form.getInputProps('name')}
          />
          <TextInput
            label="Description"
            {...form.getInputProps('description')}
          />
          <Select
            label="Deliver Policy"
            description="Choose all retained messages, only new ones, the last message or the last per subject."
            data={deliverPolicyOptions}
            {...form.getInputProps('deliverPolicy')}
          />
          <Select
            label="Ack Policy"
            description="Explicit acknowledges each message separately. All also acknowledges earlier messages. None skips acknowledgments."
            data={ackPolicyOptions}
            {...form.getInputProps('ackPolicy')}
          />
          <TextInput
            label="Filter Subject"
            {...form.getInputProps('filterSubject')}
          />
          <NumberInput
            label="Max Deliver"
            description="-1 for unlimited, or at least 1"
            {...form.getInputProps('maxDeliver')}
          />
          <WriteError error={createMutation.error} action="create consumer" />
          <WriteDestination id={destinationId} environmentId={selectedEnvironmentId} resource={`Stream ${streamName}`} />
          <Group justify="flex-end">
            <Button variant="subtle" onClick={close} disabled={createMutation.isPending}>Cancel</Button>
            <Button
              type="submit"
              aria-describedby={destinationId}
              loading={createMutation.isPending}
            >
              Create
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
