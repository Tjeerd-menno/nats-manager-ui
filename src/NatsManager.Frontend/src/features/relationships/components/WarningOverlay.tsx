import { Badge, Tooltip } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { ResourceHealthStatus } from '../types';

interface WarningOverlayProps {
  status: ResourceHealthStatus;
}

export function WarningOverlay({ status }: Readonly<WarningOverlayProps>) {
  if (status === 'Healthy' || status === 'Unknown') {
    return null;
  }

  const colors = { Warning: 'yellow', Stale: 'gray', Unavailable: 'red', Degraded: 'red' };

  return (
    <Tooltip label={`Resource status: ${status}`}>
      <Badge
        aria-label={`Resource status ${status}`}
        color={colors[status]}
        leftSection={<IconAlertTriangle size={10} />}
        size="xs"
        variant="filled"
      >
        {status}
      </Badge>
    </Tooltip>
  );
}
