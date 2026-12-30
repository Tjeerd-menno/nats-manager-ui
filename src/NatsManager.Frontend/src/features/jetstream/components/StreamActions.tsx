import { Button, Group, Menu, Text } from '@mantine/core';
import { type RefObject, useState } from 'react';
import { IconChevronDown } from '@tabler/icons-react';
import { ConfirmActionDialog } from '../../../shared/ConfirmActionDialog';
import { useDeleteStream, usePurgeStream } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';

interface StreamActionsProps {
  streamName: string;
  messages: number;
  consumerCount: number;
  denyPurge: boolean;
  mobile: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
  onDeleted?: () => void;
}

export function StreamActions({ streamName, messages, consumerCount, denyPurge, mobile, trigger, onEdit, onDeleted }: Readonly<StreamActionsProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const deleteMutation = useDeleteStream(selectedEnvironmentId);
  const purgeMutation = usePurgeStream(selectedEnvironmentId);
  const [action, setAction] = useState<'Purge' | 'Delete' | null>(null);
  const purging = action === 'Purge';
  const messageLabel = messages === 1 ? 'message' : 'messages';
  const consumerLabel = consumerCount === 1 ? 'consumer' : 'consumers';

  function choose(item: 'Edit' | 'Purge' | 'Delete') {
    trigger.current?.focus();
    if (item === 'Edit') onEdit();
    else setAction(item);
  }

  return (
    <>
      {mobile ? (
        <Menu position="bottom-end" returnFocus>
          <Menu.Target>
            <Button ref={trigger} variant="default" size="sm" px="xs" rightSection={<IconChevronDown size={14} />}>
              Stream actions
            </Button>
          </Menu.Target>
          <Menu.Dropdown maw="calc(100vw - 1rem)">
            <Menu.Item mih={44} onClick={() => choose('Edit')}>Edit</Menu.Item>
            <Menu.Divider />
            {denyPurge && <Menu.Label>Stream policy prevents purging.</Menu.Label>}
            <Menu.Item mih={44} disabled={denyPurge} onClick={() => choose('Purge')}>Purge</Menu.Item>
            <Menu.Item mih={44} c="var(--mantine-color-red-light-color)" onClick={() => choose('Delete')}>Delete</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      ) : (
        <>
          <Button ref={trigger} variant="outline" size="xs" onClick={onEdit}>Edit</Button>
          <Group gap="xs">
            {denyPurge && <Text size="sm">Stream policy prevents purging.</Text>}
            <Button variant="outline" color="orange" size="xs" disabled={denyPurge} onClick={() => setAction('Purge')}>Purge</Button>
            <Button variant="outline" color="red" size="xs" onClick={() => setAction('Delete')}>Delete</Button>
          </Group>
        </>
      )}
      {selectedEnvironmentId && (
        <ConfirmActionDialog
          opened={action !== null && !(purging && denyPurge)}
          title={purging ? 'Purge Stream' : 'Delete Stream'}
          confirmLabel={purging ? 'Purge' : 'Delete'}
          environmentId={selectedEnvironmentId}
          resourceName={streamName}
          message={purging
            ? `Permanently remove all messages from stream “${streamName}” (last count: ${messages.toLocaleString()})? The stream and consumers will remain.`
            : `Permanently delete stream “${streamName}” along with ${messages.toLocaleString()} ${messageLabel} and ${consumerCount.toLocaleString()} ${consumerLabel}?`}
          onClose={() => setAction(null)}
          onConfirm={async () => {
            if (!action || (purging && denyPurge)) return;
            if (purging) return purgeMutation.mutateAsync(streamName);
            await deleteMutation.mutateAsync(streamName);
            onDeleted?.();
          }}
        />
      )}
    </>
  );
}
