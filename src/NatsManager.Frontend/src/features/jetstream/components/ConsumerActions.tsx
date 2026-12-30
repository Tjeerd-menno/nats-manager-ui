import { Button } from '@mantine/core';
import { useState } from 'react';
import { ConfirmActionDialog } from '../../../shared/ConfirmActionDialog';
import { useDeleteConsumer } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';

interface ConsumerActionsProps {
  streamName: string;
  consumerName: string;
}

export function ConsumerActions({ streamName, consumerName }: Readonly<ConsumerActionsProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const deleteMutation = useDeleteConsumer(selectedEnvironmentId, streamName);

  const [opened, setOpened] = useState(false);

  return (
    <>
      <Button aria-label={`Delete consumer ${consumerName} from ${streamName}`} variant="outline" color="red" size="xs" onClick={() => setOpened(true)}>Delete</Button>
      {selectedEnvironmentId && (
        <ConfirmActionDialog
          opened={opened}
          title="Delete Consumer"
          environmentId={selectedEnvironmentId}
          resourceName={consumerName}
          message={`Delete consumer “${consumerName}” from stream “${streamName}”? Its delivery progress will be lost.`}
          onClose={() => setOpened(false)}
          onConfirm={() => deleteMutation.mutateAsync(consumerName)}
        />
      )}
    </>
  );
}
