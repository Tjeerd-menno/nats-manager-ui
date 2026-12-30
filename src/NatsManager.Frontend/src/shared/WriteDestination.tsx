import { Text } from '@mantine/core';
import { useEnvironmentLabel } from './useEnvironmentLabel';

interface WriteDestinationProps {
  id: string;
  environmentId: string | null;
  resource?: string;
}

export function WriteDestination({ id, environmentId, resource }: Readonly<WriteDestinationProps>) {
  const environment = useEnvironmentLabel(environmentId);
  return (
    <Text id={id} size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
      {environment}{resource && <> · {resource}</>}
    </Text>
  );
}
