import { ResourceTable } from '../../../shared/ResourceTable';
import { ActionRow } from '../../../shared/ActionRow';
import { memo, type Ref, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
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
} from '@mantine/core';
import { useElementSize, useMediaQuery } from '@mantine/hooks';
import { IconMinus, IconPlus, IconPlayerPlay, IconPlayerPause, IconTrash } from '@tabler/icons-react';
import { maskCredentialsPrefix } from '../../../shared/maskCredentials';
import { PayloadViewer } from '../../../shared/PayloadViewer';
import { formatBytes, formatTime } from '../../../shared/formatting';
import { useLiveMessages } from '../hooks/useCoreNats';
import type { NatsLiveMessage } from '../types';
import { EmptyState } from '../../../shared/EmptyState';

const utf8Decoder = new TextDecoder();
const PREVIEW_LENGTH = 80;
// 384 UTF-8 bytes cover the preview with room for multi-byte text and redaction.
const TEXT_PREVIEW_BASE64_CHARS = 512;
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
    const prefix = msg.payloadBase64.slice(0, TEXT_PREVIEW_BASE64_CHARS);
    const decoded = utf8Decoder.decode(decodeBase64Bytes(prefix));
    const readFull = prefix.length < msg.payloadBase64.length ? () => decodePayload(msg) : undefined;
    const { text, truncated } = maskCredentialsPrefix(decoded, PREVIEW_LENGTH, readFull);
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

function revealMessage(row: HTMLTableRowElement | null) {
  row?.scrollIntoView?.({ block: 'nearest' });
}

const MessageRow = memo(function MessageRow({ msg, compact }: { readonly msg: NatsLiveMessage; readonly compact: boolean }) {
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
          <Text className="resource-name" ff="monospace" size="sm">{msg.subject}</Text>
          {compact && <>
            <Text size="sm" c="dimmed">
              {formattedTime} · {formatBytes(msg.payloadSize)} · {headerCount} {headerCount === 1 ? 'header' : 'headers'}
            </Text>
            <Text size="sm" lineClamp={2}>{preview}</Text>
          </>}
        </Table.Td>
        {!compact && <>
          <Table.Td><Text size="xs" c="dimmed">{formattedTime}</Text></Table.Td>
          <Table.Td><Text size="sm" truncate>{preview}</Text></Table.Td>
          <Table.Td>{headerCount || null}</Table.Td>
        </>}
      </ActionRow>

      {expanded && (
        <Table.Tr ref={revealMessage}>
          <Table.Td colSpan={compact ? 2 : 5} style={{ background: 'var(--mantine-color-default-hover)' }}>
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
  idle: 'Not subscribed',
  connecting: 'Subscribing',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  closed: 'Subscription closed. Check the subject and access, then try again.',
};

interface LiveMessageViewerProps {
  ref?: Ref<(subject: string) => void>;
  environmentId: string;
}

export function LiveMessageViewer({ environmentId, ref }: Readonly<LiveMessageViewerProps>) {
  const { ref: pane, width } = useElementSize();
  const compact = width < 680;
  const touch = useMediaQuery('(pointer: coarse)');
  const input = useRef<HTMLInputElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const [subjectInput, setSubjectInput] = useState('');
  const [showRequired, setShowRequired] = useState(false);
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

  const hasNextSubject = !!activeSubject && !!subjectInput && subjectInput !== activeSubject;
  const subjectError = !activeSubject && /\s/.test(subjectInput)
    ? 'Remove spaces from the subject pattern. Try orders.created.'
    : showRequired ? 'Enter a subject pattern, such as orders.created.' : undefined;

  const emptyMessages = {
    idle: subjectInput
      ? 'Select Subscribe to receive messages.'
      : 'Enter a subject pattern, then select Subscribe.',
    connecting: 'Waiting for the subscription to start…',
    connected: isPaused ? 'Select Resume to show incoming messages.' : 'Waiting for messages…',
    reconnecting: 'Waiting for the connection to return…',
    closed: 'No messages to show.',
  };

  useImperativeHandle(ref, () => (subject: string) => {
    setSubjectInput(subject);
    setShowRequired(false);
    input.current?.focus({ preventScroll: true });
    controls.current?.scrollIntoView?.({ block: 'center' });
  }, []);

  const handleSubscribe = () => {
    if (!subjectInput || subjectError) {
      setShowRequired(!subjectInput);
      input.current?.focus();
      return;
    }
    subscribe(subjectInput);
  };

  return (
    <Stack ref={pane}>
      <Group ref={controls} gap="sm">
        <TextInput
          ref={input}
          placeholder="Subject pattern, e.g. orders.>"
          value={subjectInput || activeSubject || ''}
          label={hasNextSubject ? 'Next subject' : undefined}
          description={hasNextSubject ? 'Unsubscribe, then select Subscribe to switch.' : undefined}
          onChange={(e) => {
            setSubjectInput(e.currentTarget.value);
            setShowRequired(false);
          }}
          error={subjectError}
          readOnly={activeSubject !== null}
          flex={{ base: '1 1 100%', sm: '1 1 240px' }}
          aria-label={hasNextSubject ? undefined : 'Subject pattern'}
        />
        {activeSubject ? (
          <Button color="red" variant="light" onClick={unsubscribe}>
            Unsubscribe
          </Button>
        ) : (
          <Button onClick={handleSubscribe}>{subscriptionStatus === 'closed' ? 'Retry subscription' : 'Subscribe'}</Button>
        )}
        <Text size="sm" role="status" style={{ overflowWrap: 'anywhere' }}>
          <span>{subscriptionLabels[subscriptionStatus]}</span>
          {activeSubject && <> to <strong>{activeSubject}</strong></>}
        </Text>
      </Group>

      <Group gap="sm">
        <Group gap="xs">
          <Text size="sm">Cap:</Text>
          {touch && (
            <ActionIcon size={44} variant="light" aria-label="Decrease message cap" disabled={cap <= 100} onClick={() => setCap(cap - 50)}>
              <IconMinus size={16} />
            </ActionIcon>
          )}
          <NumberInput
            value={cap}
            onChange={(v) => setCap(Number(v))}
            min={100}
            max={500}
            step={50}
            w={touch ? 76 : 100}
            size={touch ? 'md' : 'xs'}
            hideControls={touch}
            styles={touch ? { input: { minHeight: 44 } } : undefined}
            aria-label="Message cap"
          />
          {touch && (
            <ActionIcon size={44} variant="light" aria-label="Increase message cap" disabled={cap >= 500} onClick={() => setCap(cap + 50)}>
              <IconPlus size={16} />
            </ActionIcon>
          )}
        </Group>

        <Group gap="sm">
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
            size={touch ? 44 : 'md'}
            onClick={clear}
            title="Clear messages"
            aria-label="Clear messages"
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      </Group>

      {messages.length === 0 ? (
        !subjectError && <EmptyState message={emptyMessages[subscriptionStatus]} />
      ) : (
        <ResourceTable minWidth={0}>
          <Table.Thead>
            <Table.Tr>
              {compact ? <Table.Th>Message</Table.Th> : <>
                <Table.Th>Subject</Table.Th>
                <Table.Th w={125}>Time</Table.Th>
                <Table.Th>Payload Preview</Table.Th>
                <Table.Th w={95}>Headers</Table.Th>
              </>}
              <Table.Th w={40} aria-label="Details" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {messages.map((msg) => (
              <MessageRow key={getMessageKey(msg)} msg={msg} compact={compact} />
            ))}
          </Table.Tbody>
        </ResourceTable>
      )}
    </Stack>
  );
}
