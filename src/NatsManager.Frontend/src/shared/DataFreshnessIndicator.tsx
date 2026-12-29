import { Badge } from '@mantine/core';

interface DataFreshnessIndicatorProps {
  freshness: 'live' | 'recent' | 'stale';
  timestamp?: string;
}

const colorMap = {
  live: 'green',
  recent: 'yellow',
  stale: 'red',
} as const;

export function DataFreshnessIndicator({ freshness, timestamp }: Readonly<DataFreshnessIndicatorProps>) {
  const title = timestamp ? `Last updated: ${new Date(timestamp).toLocaleString()}` : undefined;
  if (freshness === 'live') return <span title={title}>{freshness}</span>;
  return (
    <Badge
      color={colorMap[freshness]}
      variant="dot"
      title={title}
    >
      {freshness}
    </Badge>
  );
}
