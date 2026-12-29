import { Button, Group } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useDeleteStream, usePurgeStream } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';

interface StreamActionsProps {
  streamName: string;
  onDeleted?: () => void;
}

export function StreamActions({ streamName, onDeleted }: Readonly<StreamActionsProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const deleteMutation = useDeleteStream(selectedEnvironmentId);
  const purgeMutation = usePurgeStream(selectedEnvironmentId);

  const handleDelete = () => {
    modals.openConfirmModal({
      title: 'Delete Stream',
      children: `Delete stream "${streamName}"? This action cannot be undone.`,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        await deleteMutation.mutateAsync(streamName);
        onDeleted?.();
      },
    });
  };

  const handlePurge = () => {
    modals.openConfirmModal({
      title: 'Purge Stream',
      children: `Purge all messages from stream "${streamName}"? This action cannot be undone.`,
      labels: { confirm: 'Purge', cancel: 'Cancel' },
      confirmProps: { color: 'orange' },
      onConfirm: async () => {
        await purgeMutation.mutateAsync(streamName);
      },
    });
  };

  return (
    <Group>
      <Button
        variant="outline"
        color="orange"
        size="xs"
        onClick={handlePurge}
        loading={purgeMutation.isPending}
      >
        Purge
      </Button>
      <Button
        variant="outline"
        color="red"
        size="xs"
        onClick={handleDelete}
        loading={deleteMutation.isPending}
      >
        Delete
      </Button>
    </Group>
  );
}
