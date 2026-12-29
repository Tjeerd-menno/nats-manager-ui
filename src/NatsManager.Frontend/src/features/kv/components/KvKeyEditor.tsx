import { Modal, TextInput, Textarea, Stack, Button, Group, Alert } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import { usePutKvKey } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { validateNonEmpty } from '../../../shared/validation';

interface KvKeyFormProps {
  onClose: () => void;
  bucketName: string;
  editKey?: string;
  editValue?: string;
  editRevision?: number;
  latin1?: boolean;
}

export function KvKeyEditor({ opened, ...props }: Readonly<KvKeyFormProps & { opened: boolean }>) {
  return (
    <Modal opened={opened} onClose={props.onClose} title={props.editKey ? `Edit Key: ${props.editKey}` : 'Create Key'}>
      {opened && <KvKeyForm {...props} />}
    </Modal>
  );
}

function KvKeyForm({ onClose, bucketName, editKey, editValue, editRevision, latin1 }: Readonly<KvKeyFormProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const putKey = usePutKvKey(selectedEnvironmentId, bucketName);
  const isEdit = !!editKey;

  const form = useForm({
    initialValues: {
      key: editKey ?? '',
      value: editValue ?? '',
    },
    validate: {
      key: (v) => validateNonEmpty(v, 'Key'),
      value: (v) => latin1 && /[^\t\n\r -~\xA0-\xFF]/.test(v) ? 'Use printable Latin-1 characters only.' : null,
    },
  });

  const handleSubmit = form.onSubmit((values) => {
    let binary = values.value;
    if (!latin1) {
      binary = '';
      for (const byte of new TextEncoder().encode(values.value)) {
        binary += String.fromCodePoint(byte);
      }
    }
    putKey.mutate(
      {
        key: values.key,
        value: btoa(binary),
        expectedRevision: isEdit ? editRevision : undefined,
      },
      { onSuccess: onClose },
    );
  });

  return (
    <form onSubmit={handleSubmit}>
      <Stack>
        {isEdit && editRevision !== undefined && (
          <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
            This will update revision {editRevision}. If the key has been modified since, the update will fail.
          </Alert>
        )}
        <TextInput
          label="Key"
          required
          disabled={isEdit}
          {...form.getInputProps('key')}
        />
        <Textarea
          label="Value"
          description={latin1 ? 'This value will be saved as Latin-1.' : undefined}
          autosize
          minRows={4}
          maxRows={12}
          {...form.getInputProps('value')}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={putKey.isPending}>
            {isEdit ? 'Update' : 'Create'}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
