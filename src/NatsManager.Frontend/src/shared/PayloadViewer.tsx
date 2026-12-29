import { memo, useMemo, useState } from 'react';
import { maskCredentialsPrefix } from './maskCredentials';
import { Paper, SegmentedControl, Code, Text, ScrollArea, Badge, Group } from '@mantine/core';

interface PayloadViewerProps {
  data: string | null | undefined;
  contentType?: string;
  maxLength?: number;
}

const MODE_OPTIONS = [
  { label: 'Structured', value: 'structured' },
  { label: 'Raw', value: 'raw' },
];

function detectContentType(data: string): string {
  const trimmed = data.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.startsWith('<')) return 'xml';
  return 'text';
}

export const PayloadViewer = memo(function PayloadViewer({ data, contentType, maxLength = 10000 }: Readonly<PayloadViewerProps>) {
  const [mode, setMode] = useState<string>('structured');

  const prepared = useMemo(() => {
    if (data == null || data.length === 0) return null;
    const { text: maskedData, truncated: isTruncated } = maskCredentialsPrefix(data, maxLength);
    const detected = contentType ?? detectContentType(maskedData);
    return { maskedData, isTruncated, detected };
  }, [data, contentType, maxLength]);

  const structuredContent = useMemo(() => {
    if (!prepared) return '';
    if (prepared.detected === 'json') {
      try {
        const parsed: unknown = JSON.parse(prepared.maskedData);
        return JSON.stringify(parsed, null, 2);
      } catch {
        return prepared.maskedData;
      }
    }
    return prepared.maskedData;
  }, [prepared]);

  if (!prepared || data == null || data.length === 0) {
    return <Text size="sm" c="dimmed">No payload data</Text>;
  }

  return (
    <Paper p="sm" withBorder>
      <Group justify="space-between" mb="xs">
        <Group gap="xs">
          <span>{prepared.detected}</span>
          {prepared.isTruncated && (
            <Badge size="sm" color="orange" variant="light">
              Truncated ({data.length.toLocaleString()} bytes)
            </Badge>
          )}
        </Group>
        <SegmentedControl
          size="xs"
          value={mode}
          onChange={setMode}
          data={MODE_OPTIONS}
        />
      </Group>
      <ScrollArea.Autosize mah={400}>
        <Code block>{mode === 'structured' ? structuredContent : prepared.maskedData}</Code>
      </ScrollArea.Autosize>
    </Paper>
  );
});
