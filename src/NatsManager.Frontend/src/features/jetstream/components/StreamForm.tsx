import { useEnvironmentLabel } from '../../../shared/useEnvironmentLabel';
import { WriteError } from '../../../shared/WriteError';
import { ActionIcon, Box, Text, Modal, TextInput, Select, NumberInput, Button, Group, Stack, SimpleGrid, TagsInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMinus, IconPlus } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useForm } from '@mantine/form';
import { useCreateStream, useUpdateStream } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { validateInteger, validateNatsName, validateNatsSubject, validateUnlimitedInteger } from '../../../shared/validation';
import type { StreamConfig } from '../types';

interface StreamFormProps {
  opened: boolean;
  onClose: () => void;
  existingConfig?: StreamConfig | null;
}

interface FormValues {
  name: string;
  description: string;
  subjects: string[];
  retentionPolicy: string;
  storageType: string;
  maxMessages: number;
  maxBytes: number;
  replicas: number;
  discardPolicy: string;
}

const retentionOptions = [
  { value: 'Limits', label: 'Limits' },
  { value: 'Interest', label: 'Interest' },
  { value: 'WorkQueue', label: 'Work Queue' },
];

const storageOptions = [
  { value: 'File', label: 'File' },
  { value: 'Memory', label: 'Memory' },
];

const discardOptions = [
  { value: 'Old', label: 'Old' },
  { value: 'New', label: 'New' },
];

function revealWriteError(node: HTMLDivElement | null) {
  node?.scrollIntoView?.({ block: 'start' });
}

function touchLimitControls(label: string, value: number, unlimited: boolean, update: (next: number) => void) {
  const min = unlimited ? -1 : 1;
  const max = unlimited ? Number.MAX_SAFE_INTEGER : 5;
  return (input: ReactNode) => (
    <Group wrap="nowrap" gap={6}>
      <ActionIcon style={{ width: 44, height: 44 }} variant="light" aria-label={`Decrease ${label}`}
        disabled={!Number.isSafeInteger(value) || value <= min}
        onClick={() => update(value === 1 ? -1 : value - 1)}>
        <IconMinus size={16} />
      </ActionIcon>
      <Box flex={1} miw={0}>{input}</Box>
      <ActionIcon style={{ width: 44, height: 44 }} variant="light" aria-label={`Increase ${label}`}
        disabled={!Number.isSafeInteger(value) || value >= max}
        onClick={() => update(Math.max(1, value + 1))}>
        <IconPlus size={16} />
      </ActionIcon>
    </Group>
  );
}

export function StreamForm({ opened, onClose, existingConfig }: Readonly<StreamFormProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const environment = useEnvironmentLabel(opened ? selectedEnvironmentId : null);
  const createMutation = useCreateStream(selectedEnvironmentId);
  const updateMutation = useUpdateStream(selectedEnvironmentId);
  const isEditing = !!existingConfig;
  const touch = useMediaQuery('(pointer: coarse)');

  const form = useForm<FormValues>({
    initialValues: {
      name: existingConfig?.name ?? '',
      description: existingConfig?.description ?? '',
      subjects: existingConfig?.subjects ?? [],
      retentionPolicy: existingConfig?.retentionPolicy ?? 'Limits',
      storageType: existingConfig?.storageType ?? 'File',
      maxMessages: existingConfig?.maxMessages ?? -1,
      maxBytes: existingConfig?.maxBytes ?? -1,
      replicas: existingConfig?.replicas ?? 1,
      discardPolicy: existingConfig?.discardPolicy ?? 'Old',
    },
    validate: {
      name: (value) => {
        if (isEditing) return null;
        if (value.includes('.')) return 'Replace dots with hyphens or underscores.';
        if (/[^A-Za-z0-9_-]/.test(value.trim())) return 'Use letters, numbers, hyphens, or underscores in the stream name.';
        return validateNatsName(value, 'Stream name');
      },
      subjects: (value) => {
        if (value.length === 0) return 'At least one subject is required';
        for (const subject of value) {
          const error = validateNatsSubject(subject, 'Subject');
          if (error) return error;
        }
        return null;
      },
      maxMessages: (value) => validateUnlimitedInteger(value, 'Max Messages', 1),
      maxBytes: (value) => validateUnlimitedInteger(value, 'Max Bytes', 1),
      replicas: (value) => validateInteger(value, 'Replicas', 1, 5),
    },
  });

  const mutation = isEditing ? updateMutation : createMutation;
  const close = () => {
    if (mutation.isPending) return;
    if (mutation.isError) mutation.reset();
    onClose();
  };
  const onSuccess = () => {
    form.reset();
    onClose();
  };

  const handleSubmit = form.onSubmit((values) => {
    if (mutation.isPending) return;
    if (isEditing) {
      updateMutation.mutate({
        name: existingConfig.name,
        description: values.description || undefined,
        subjects: values.subjects,
        maxMessages: values.maxMessages,
        maxBytes: values.maxBytes,
        replicas: values.replicas,
      }, { onSuccess });
    } else {
      createMutation.mutate({
        name: values.name,
        description: values.description || undefined,
        subjects: values.subjects,
        retentionPolicy: values.retentionPolicy,
        storageType: values.storageType,
        maxMessages: values.maxMessages,
        maxBytes: values.maxBytes,
        replicas: values.replicas,
        discardPolicy: values.discardPolicy,
      }, { onSuccess });
    }
  }, errors => {
    const first = Object.keys(errors)[0];
    if (!first) return;
    const field = form.getInputNode(first);
    const section = field?.closest('details');
    if (section) section.open = true;
    field?.focus();
    field?.scrollIntoView?.({ block: 'center' });
  });

  function limitInput(field: 'maxMessages' | 'maxBytes' | 'replicas', label: string) {
    const unlimited = field !== 'replicas';
    const value = Number(form.values[field]);
    return (
      <NumberInput
        label={label}
        description={unlimited ? '-1 for unlimited, or at least 1' : undefined}
        inputWrapperOrder={['label', 'input', 'error', 'description']}
        min={unlimited ? undefined : 1}
        max={unlimited ? undefined : 5}
        hideControls={touch}
        inputContainer={touch ? touchLimitControls(label, value, unlimited, next => form.setFieldValue(field, next)) : undefined}
        {...form.getInputProps(field)}
      />
    );
  }

  const { maxMessages, maxBytes, replicas } = form.values;
  const limits = [
    maxMessages === -1 ? 'Unlimited messages' : `${maxMessages.toLocaleString()} messages`,
    maxBytes === -1 ? 'unlimited bytes' : `${maxBytes.toLocaleString()} bytes`,
    `${replicas} ${replicas === 1 ? 'replica' : 'replicas'}`,
  ].join(' · ');

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={isEditing ? 'Update Stream' : 'Create Stream'}
      size="lg"
      styles={{
        content: { display: 'flex', flexDirection: 'column' },
        body: { display: 'grid', minHeight: 0, padding: 0 },
      }}
    >
      <form noValidate onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateRows: 'minmax(5rem, 1fr) auto', minHeight: 0 }}>
        <Stack gap="sm" pb="sm" style={{ overflowY: 'auto', paddingInline: 16 }}>
          {!isEditing && (
            <TextInput
              label="Name"
              placeholder="my-stream"
              required
              description={form.errors.name ? undefined : 'Letters, numbers, hyphens, and underscores only'}
              {...form.getInputProps('name')}
            />
          )}
          <TagsInput
            label="Subjects"
            withAsterisk
            aria-required="true"
            placeholder="Type a subject and press Enter"
            {...form.getInputProps('subjects')}
          />
          <TextInput
            label="Description"
            {...form.getInputProps('description')}
          />
          {!isEditing && (
            <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="sm">
              <Select
                label="Retention Policy"
                description={form.values.retentionPolicy === 'Limits'
                  ? 'Keep messages up to the stream limits.'
                  : 'Remove messages as consumers acknowledge them.'}
                inputWrapperOrder={['label', 'input', 'description', 'error']}
                allowDeselect={false}
                data={retentionOptions}
                {...form.getInputProps('retentionPolicy')}
              />
              <Select
                label="Storage Type"
                allowDeselect={false}
                data={storageOptions}
                {...form.getInputProps('storageType')}
              />
              <Select
                label="Discard Policy"
                description={form.values.discardPolicy === 'Old'
                  ? 'Remove the oldest messages at the limit.'
                  : 'Reject new messages at the limit.'}
                inputWrapperOrder={['label', 'input', 'description', 'error']}
                allowDeselect={false}
                data={discardOptions}
                {...form.getInputProps('discardPolicy')}
              />
            </SimpleGrid>
          )}
          <details open={isEditing}>
            <summary style={{ cursor: 'pointer', minHeight: 44, overflowWrap: 'anywhere' }}>
              <Text component="span" fw={600} size="sm">Limits and replicas</Text>
              <Text component="span" display="block" size="sm" c="dimmed">{limits}</Text>
            </summary>
            <SimpleGrid cols={touch ? 1 : { base: 1, xs: 3 }} spacing="sm" mt="xs">
              {limitInput('maxMessages', 'Max Messages')}
              {limitInput('maxBytes', 'Max Bytes')}
              {limitInput('replicas', 'Replicas')}
            </SimpleGrid>
          </details>
          {mutation.error && (
            <div ref={revealWriteError}>
              <WriteError error={mutation.error} action={isEditing ? 'update stream' : 'create stream'}
                conflict={isEditing ? 'Review the latest stream configuration before applying your changes.' : undefined} />
            </div>
          )}
        </Stack>
        <Group justify="space-between" gap="xs" style={{ padding: 16, borderTop: '1px solid var(--mantine-color-default-border)' }}>
          <Text size="sm" fw={600} style={{ flex: '1 1 11rem', overflowWrap: 'anywhere' }}>
            {environment}{existingConfig && <> · Stream {existingConfig.name}</>}
          </Text>
          <Group justify="flex-end" gap="xs" ml="auto">
            <Button style={{ paddingInline: 10 }} variant="subtle" onClick={close} disabled={mutation.isPending}>Cancel</Button>
            <Button
              type="submit"
              style={{ paddingInline: 10 }}
              loading={mutation.isPending}
            >
              {isEditing ? 'Update' : 'Create'}
            </Button>
          </Group>
        </Group>
      </form>
    </Modal>
  );
}
