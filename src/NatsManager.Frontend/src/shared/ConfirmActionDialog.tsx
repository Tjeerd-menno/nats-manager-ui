import { Modal, Text, TextInput, Group, Button } from '@mantine/core';
import { useState } from 'react';
import { useEnvironmentLabel } from './useEnvironmentLabel';

function TargetEnvironment({ id }: { readonly id: string }) {
  const label = useEnvironmentLabel(id);
  return <Text fw={600} mb="xs">Environment: {label}</Text>;
}

interface ConfirmActionDialogProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<unknown>;
  environmentId?: string;
  title: string;
  message: string;
  resourceName: string;
  confirmLabel?: string;
  isLoading?: boolean;
}

export function ConfirmActionDialog({
  opened,
  onClose,
  onConfirm,
  title,
  message,
  resourceName,
  environmentId,
  confirmLabel = 'Delete',
  isLoading = false,
}: Readonly<ConfirmActionDialogProps>) {
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = saving || isLoading;
  const isConfirmed = !failed && !!resourceName && confirmation === resourceName;

  const handleClose = () => {
    setConfirmation('');
    setFailed(false);
    onClose();
  };

  const handleConfirm = async () => {
    if (!isConfirmed || pending) return;
    setSaving(true);
    setFailed(false);
    try {
      await onConfirm();
      handleClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened={opened} onClose={handleClose} title={title} transitionProps={{ exitDuration: 0 }}
      withCloseButton={!pending} closeOnEscape={!pending} closeOnClickOutside={!pending}>
      {opened && environmentId && <TargetEnvironment id={environmentId} />}
      <Text mb="md" style={{ overflowWrap: 'anywhere' }}>{message}</Text>
      <TextInput
        label={`Type ${resourceName} to confirm`}
        disabled={pending || failed}
        autoComplete="off"
        value={confirmation}
        onChange={(e) => setConfirmation(e.currentTarget.value)}
        placeholder={resourceName}
        mb="lg"
      />
      {failed && <Text c="red" role="alert" mb="md">Could not confirm the result. Refresh the resource before trying again.</Text>}
      <Group justify="flex-end">
        <Button variant="default" disabled={pending} onClick={handleClose}>Cancel</Button>
        <Button
          color="red"
          onClick={handleConfirm}
          disabled={!isConfirmed}
          loading={pending}
        >
          {confirmLabel}
        </Button>
      </Group>
    </Modal>
  );
}
