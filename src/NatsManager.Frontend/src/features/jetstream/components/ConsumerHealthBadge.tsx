import { Badge } from '@mantine/core';

interface ConsumerHealthBadgeProps {
  isHealthy: boolean;
}

export function ConsumerHealthBadge({ isHealthy }: Readonly<ConsumerHealthBadgeProps>) {
  if (isHealthy) return <span>Healthy</span>;

  return (
    <Badge color="red" variant="filled" size="sm">
      Unhealthy
    </Badge>
  );
}
