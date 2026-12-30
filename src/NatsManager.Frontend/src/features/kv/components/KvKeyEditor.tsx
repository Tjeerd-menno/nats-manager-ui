import { useEnvironmentLabel } from '../../../shared/useEnvironmentLabel';
import { useState } from 'react';
import { isAxiosError } from 'axios';
import { Code, Text, Modal, TextInput, Textarea, Stack, Button, Group, Alert } from '@mantine/core';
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
  onCompare?: () => void;
  comparing?: boolean;
  comparisonFailed?: boolean;
  latest?: { text: string; latin1: boolean; revision: number };
}

export function KvKeyEditor({ opened, ...props }: Readonly<KvKeyFormProps & { opened: boolean }>) {
  return (
    <Modal opened={opened} onClose={props.onClose} title={props.editKey ? `Edit Key: ${props.editKey}` : 'Create Key'}>
      {opened && <KvKeyForm {...props} />}
    </Modal>
  );
}

function KvKeyForm({
  onClose, bucketName, editKey, editValue, editRevision, latin1,
  onCompare, comparing, comparisonFailed, latest,
}: Readonly<KvKeyFormProps>) {
  const [revision, setRevision] = useState(editRevision);
  const [compare, setCompare] = useState(false);
  const { selectedEnvironmentId } = useEnvironmentContext();
  const environment = useEnvironmentLabel(selectedEnvironmentId);
  const putKey = usePutKvKey(selectedEnvironmentId, bucketName);
  const isEdit = !!editKey;
  const conflict = isEdit && isAxiosError(putKey.error) && putKey.error.response?.status === 409;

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
    if (conflict || putKey.isPending) return;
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
        expectedRevision: isEdit ? revision : undefined,
      },
      { onSuccess: onClose },
    );
  });

  return (
    <form onSubmit={handleSubmit}>
      <Stack>
        <Text fw={600}>{environment} · {bucketName}{isEdit && <> / {editKey}</>}</Text>
        {conflict && (
          <Alert color="orange" title="This key changed while you were editing" role="alert">
            <Stack gap="xs">
              <Text size="sm">Your draft is still below. Compare it with the latest value before updating.</Text>
              <Button variant="default" loading={comparing} onClick={() => { setCompare(true); onCompare?.(); }}>
                Compare latest value
              </Button>
              {compare && !comparing && (
                comparisonFailed || !latest || latest.revision <= (revision ?? 0) || latest.latin1 !== !!latin1
                  ? <Text size="sm">No newer compatible value available. Check the key and try comparing again.</Text>
                  : <>
                      <Text size="sm">Current value at revision {latest.revision}</Text>
                      <Code block mah={180} style={{ overflow: 'auto' }}>{latest.text || '(empty)'}</Code>
                      <Button variant="default" h="auto" py="xs" styles={{ label: { whiteSpace: 'normal', overflowWrap: 'anywhere' } }} onClick={() => {
                        setRevision(latest.revision);
                        setCompare(false);
                        putKey.reset();
                      }}>
                        Keep draft and target revision {latest.revision}
                      </Button>
                    </>
              )}
            </Stack>
          </Alert>
        )}
        {!conflict && putKey.error && (
          <Alert color="red" role="alert">Could not save this key. Check your access and try again.</Alert>
        )}
        {!putKey.error && isEdit && revision !== undefined && (
          <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
            This will update revision {revision}. If the key has been modified since, the update will fail.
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
          <Button type="submit" loading={putKey.isPending} disabled={conflict}>
            {isEdit ? 'Update' : 'Create'}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
