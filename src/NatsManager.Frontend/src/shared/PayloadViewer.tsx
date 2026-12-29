import { useState } from 'react';
import { maskCredentials } from './maskCredentials';
import { Paper, SegmentedControl, Code, Text, ScrollArea, Badge, Group } from '@mantine/core';

interface PayloadViewerProps {
  data: string | null | undefined;
  contentType?: string;
  maxLength?: number;
}

function detectContentType(data: string): string {
  const trimmed = data.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.startsWith('<')) return 'xml';
  return 'text';
}

export function PayloadViewer({ data, contentType, maxLength = 10000 }: Readonly<PayloadViewerProps>) {
  const [mode, setMode] = useState<string>('structured');

  if (data == null || data.length === 0) {
    return <Text size="sm" c="dimmed">No payload data</Text>;
  }

  const redacted = maskCredentials(data);
  const isTruncated = redacted.length > maxLength;
  const maskedData = isTruncated ? redacted.slice(0, maxLength) : redacted;
  const detected = contentType ?? detectContentType(maskedData);

  const renderStructured = () => {
    if (detected === 'json') {
      try {
        const parsed = JSON.parse(maskedData);
        return <Code block>{JSON.stringify(parsed, null, 2)}</Code>;
      } catch {
        return <Code block>{maskedData}</Code>;
      }
    }
    return <Code block>{maskedData}</Code>;
  };

  return (
    <Paper p="sm" withBorder>
      <Group justify="space-between" mb="xs">
        <Group gap="xs">
          <span>{detected}</span>
          {isTruncated && (
            <Badge size="sm" color="orange" variant="light">
              Truncated ({data.length.toLocaleString()} bytes)
            </Badge>
          )}
        </Group>
        <SegmentedControl
          size="xs"
          value={mode}
          onChange={setMode}
          data={[
            { label: 'Structured', value: 'structured' },
            { label: 'Raw', value: 'raw' },
          ]}
        />
      </Group>
      <ScrollArea.Autosize mah={400}>
        {mode === 'structured' ? renderStructured() : <Code block>{maskedData}</Code>}
      </ScrollArea.Autosize>
    </Paper>
  );
}
