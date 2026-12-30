import { Badge } from '@mantine/core';
import type { ConnectionStatus } from '../types';

const statusColors: Record<ConnectionStatus, string> = {
  Available: 'green',
  Degraded: 'yellow',
  Unavailable: 'red',
  Unknown: 'gray',
};

interface ConnectionStatusBadgeProps {
  status: ConnectionStatus;
}

export function ConnectionStatusBadge({ status }: Readonly<ConnectionStatusBadgeProps>) {
  if (status === 'Available') return <span>{status}</span>;

  return (
    <Badge color={statusColors[status]} variant="filled" size="md" autoContrast>
      {status}
    </Badge>
  );
}
