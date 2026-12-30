import { ResourceTable } from '../../../shared/ResourceTable';
import { ActionRow } from '../../../shared/ActionRow';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  Stack,
  Group,
  TextInput,
  Button,
  ActionIcon,
  Badge,
  NumberInput,
  Table,
  Text,
  Alert,
} from '@mantine/core';
import { IconPlayerPlay, IconPlayerPause, IconTrash } from '@tabler/icons-react';
import { maskCredentialsPrefix } from '../../../shared/maskCredentials';
import { PayloadViewer } from '../../../shared/PayloadViewer';
import { formatTime } from '../../../shared/formatting';
import { useLiveMessages } from '../hooks/useCoreNats';
import type { NatsLiveMessage } from '../types';
import { EmptyState } from '../../../shared/EmptyState';

const utf8Decoder = new TextDecoder();
const PREVIEW_LENGTH = 80;
// 28 bytes rendered as space-separated 2-char hex is 83 chars (> PREVIEW_LENGTH).
const HEX_PREVIEW_MAX_BYTES = 28;
const HEX_PREVIEW_MAX_BASE64_CHARS = Math.ceil(HEX_PREVIEW_MAX_BYTES / 3) * 4;
const HEX_TABLE = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'));

let nextMessageKey = 0;
const messageKeys = new WeakMap<NatsLiveMessage, number>();

function getMessageKey(msg: NatsLiveMessage): number {
  let key = messageKeys.get(msg);
  if (key === undefined) {
    key = nextMessageKey;
    nextMessageKey += 1;
    messageKeys.set(msg, key);
  }
  return key;
}

function decodeBase64Bytes(base64: string, maxBytes?: number): Uint8Array {
  const encoded = maxBytes !== undefined && base64.length > HEX_PREVIEW_MAX_BASE64_CHARS
    ? base64.slice(0, Math.ceil(maxBytes / 3) * 4)
    : base64;
  const binary = atob(encoded);
  const length = maxBytes !== undefined ? Math.min(binary.length, maxBytes) : binary.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = binary.codePointAt(i)!;
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  const parts = new Array<string>(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    parts[i] = HEX_TABLE[bytes[i]!]!;
  }
  return parts.join(' ');
}

function formatPayload(msg: NatsLiveMessage): string {
  if (msg.isBinary) {
    const bytes = decodeBase64Bytes(msg.payloadBase64, HEX_PREVIEW_MAX_BYTES);
    const hex = bytesToHex(bytes);
    const hasMore = msg.payloadSize > HEX_PREVIEW_MAX_BYTES || hex.length > PREVIEW_LENGTH;
    const preview = hasMore ? `${hex.slice(0, PREVIEW_LENGTH)}…` : hex;
    return `Binary payload (${msg.payloadSize} bytes, hex): ${preview}`;
  }
  try {
    const bytes = decodeBase64Bytes(msg.payloadBase64);
    const decoded = utf8Decoder.decode(bytes);
    const { text, truncated } = maskCredentialsPrefix(decoded, PREVIEW_LENGTH);
    return truncated ? `${text}…` : text;
  } catch {
    return `<${msg.payloadSize} bytes>`;
  }
}

function decodePayload(msg: NatsLiveMessage): string {
  const bytes = decodeBase64Bytes(msg.payloadBase64);
  if (msg.isBinary) {
    return bytesToHex(bytes);
  }
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return msg.payloadBase64;
  }
}

const MessageRow = memo(function MessageRow({ msg }: { readonly msg: NatsLiveMessage }) {
  const [expanded, setExpanded] = useState(false);
  const headerEntries = useMemo(() => Object.entries(msg.headers), [msg.headers]);
  const headerCount = headerEntries.length;
  const formattedTime = useMemo(() => formatTime(msg.receivedAt), [msg.receivedAt]);
  const preview = useMemo(() => formatPayload(msg), [msg]);
  const decodedPayload = useMemo(() => (expanded ? decodePayload(msg) : ''), [expanded, msg]);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);

  return (
    <>
      <ActionRow label={`Toggle message for ${msg.subject}`} expanded={expanded} onActivate={handleToggle}>
        <Table.Td>
          <Text ff="monospace" size="sm">
            {msg.subject}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="xs" c="dimmed">
            {formattedTime}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {preview}
          </Text>
        </Table.Td>
        <Table.Td>
          {headerCount || null}
        </Table.Td>
      </ActionRow>

      {expanded && (
        <Table.Tr>
          <Table.Td colSpan={5} style={{ background: 'var(--mantine-color-default-hover)' }}>
            <Stack p="xs" gap="xs">
              {msg.isBinary && (
                <Text size="xs" fw={600}>
                  Binary payload rendered as hex bytes
                </Text>
              )}
              <PayloadViewer data={decodedPayload} contentType={msg.isBinary ? 'hex' : undefined} />
              {headerCount > 0 && (
                <div>
                  <Text size="xs" fw={600} mb={4}>
                    Headers
                  </Text>
                  {headerEntries.map(([key, value]) => (
                    <Group key={key} gap="xs">
                      <Text size="xs" ff="monospace" fw={600}>
                        {key}:
                      </Text>
                      <Text size="xs" ff="monospace">
                        {value}
                      </Text>
                    </Group>
                  ))}
                </div>
              )}
              {msg.replyTo && (
                <Group gap="xs">
                  <Text size="xs" fw={600}>
                    Reply-To:
                  </Text>
                  <Text size="xs" ff="monospace">
                    {msg.replyTo}
                  </Text>
                </Group>
              )}
            </Stack>
          </Table.Td>
        </Table.Tr>
      )}
    </>
  );
});

const subscriptionLabels = {
  idle: 'Disconnected',
  connecting: 'Subscribing',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
};

interface LiveMessageViewerProps {
  environmentId: string;
}

export function LiveMessageViewer({ environmentId }: Readonly<LiveMessageViewerProps>) {
  const [subjectInput, setSubjectInput] = useState('');
  const [subjectError, setSubjectError] = useState<string | undefined>();
  const {
    messages,
    isConnected,
    subscriptionStatus,
    activeSubject,
    isPaused,
    pendingCount,
    cap,
    setCap,
    subscribe,
    unsubscribe,
    pause,
    resume,
    clear,
  } = useLiveMessages(environmentId);

  const handleSubscribe = () => {
    if (!subjectInput.trim()) {
      setSubjectError('Subject pattern is required');
      return;
    }
    if (subjectInput.includes(' ')) {
      setSubjectError('Subject pattern must not contain spaces');
      return;
    }
    setSubjectError(undefined);
    subscribe(subjectInput.trim());
  };

  return (
    <Stack>
      <Group gap="sm">
        <TextInput
          placeholder="Subject pattern, e.g. orders.>"
          value={activeSubject ?? subjectInput}
          onChange={(e) => {
            setSubjectInput(e.currentTarget.value);
            setSubjectError(undefined);
          }}
          error={subjectError}
          disabled={activeSubject !== null}
          style={{ flex: 1 }}
          aria-label="Subject pattern"
        />
        {activeSubject ? (
          <Button color="red" variant="light" onClick={unsubscribe}>
            Unsubscribe
          </Button>
        ) : (
          <Button onClick={handleSubscribe}>Subscribe</Button>
        )}
        <Text size="sm" role="status">{subscriptionLabels[subscriptionStatus]}</Text>
      </Group>

      {subjectInput.includes(' ') && !activeSubject && (
        <Alert color="orange" title="Invalid subject">
          Subject patterns must not contain spaces.
        </Alert>
      )}

      <Group gap="sm">
        <Group gap="xs">
          <Text size="sm">Cap:</Text>
          <NumberInput
            value={cap}
            onChange={(v) => setCap(Number(v))}
            min={100}
            max={500}
            step={50}
            style={{ width: 100 }}
            size="xs"
            aria-label="Message cap"
          />
        </Group>

        <Button
          size="xs"
          variant="light"
          leftSection={isPaused ? <IconPlayerPlay size={14} /> : <IconPlayerPause size={14} />}
          onClick={isPaused ? resume : pause}
          disabled={!isConnected}
        >
          {isPaused ? 'Resume' : 'Pause'}
          {isPaused && pendingCount > 0 && (
            <Badge size="xs" color="orange" ml={4}>
              {pendingCount}
            </Badge>
          )}
        </Button>

        <ActionIcon
          variant="light"
          color="gray"
          onClick={clear}
          title="Clear messages"
          aria-label="Clear messages"
        >
          <IconTrash size={16} />
        </ActionIcon>
      </Group>

      {messages.length === 0 ? (
        <EmptyState
          message={isConnected || activeSubject ? 'Waiting for messages…' : 'No subscription'}
        />
      ) : (
        <ResourceTable minWidth={680}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Subject</Table.Th>
              <Table.Th w={125}>Time</Table.Th>
              <Table.Th>Payload Preview</Table.Th>
              <Table.Th w={95}>Headers</Table.Th>
              <Table.Th w={40} aria-label="Details" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {messages.map((msg) => (
              <MessageRow key={getMessageKey(msg)} msg={msg} />
            ))}
          </Table.Tbody>
        </ResourceTable>
      )}
    </Stack>
  );
}
