import { useId, useMemo, useState } from 'react';
import {
  Stack,
  TextInput,
  Textarea,
  SegmentedControl,
  Button,
  Group,
  ActionIcon,
  Text,
  Notification,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconTrash, IconPlus, IconCheck, IconX } from '@tabler/icons-react';
import type { PayloadFormat, PublishRequest } from '../types';
import { useEnvironmentLabel } from '../../../shared/useEnvironmentLabel';
import { usePublishMessage } from '../hooks/useCoreNats';
import { validateNatsSubject, validateOptionalNatsSubject } from '../../../shared/validation';

function isValidJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

function isValidHexBytes(value: string): boolean {
  return value.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(value);
}

function validatePayload(format: PayloadFormat, value: string) {
  if (!value) return undefined;
  if (format === 'Json' && !isValidJson(value)) return 'Payload is not valid JSON';
  if (format === 'HexBytes' && !isValidHexBytes(value)) return 'Payload is not valid hex bytes';
  return undefined;
}

const payloadPlaceholders = {
  PlainText: 'Message content',
  Json: '{"key":"value"}',
  HexBytes: '48656c6c6f',
};

function headerError(key: string, duplicates: Set<string>) {
  const normalized = key.trim().toLowerCase();
  if (!normalized) return 'Key required';
  return duplicates.has(normalized) ? 'Duplicate key' : undefined;
}

interface HeaderRow {
  id: string;
  key: string;
  value: string;
  touched?: boolean;
}

interface PublishMessageFormProps {
  disabled?: boolean;
  maxPayload?: number;
  environmentId: string;
}

export function PublishMessageForm({ environmentId, maxPayload, disabled }: Readonly<PublishMessageFormProps>) {
  const publishHint = useId();
  const formatLabel = useId();
  const narrow = useMediaQuery('(max-width: 36em)', undefined, { getInitialValueInEffect: false });
  const [subject, setSubject] = useState('');
  const [payload, setPayload] = useState('');
  const [payloadFormat, setPayloadFormat] = useState<PayloadFormat>('PlainText');
  const [replyTo, setReplyTo] = useState('');
  const [headers, setHeaders] = useState<HeaderRow[]>([]);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);

  const environment = useEnvironmentLabel(environmentId);
  const publishMutation = usePublishMessage(environmentId);

  const bytes = useMemo(() => payloadFormat === 'HexBytes'
    ? Math.floor(payload.length / 2)
    : new TextEncoder().encode(payload).byteLength, [payload, payloadFormat]);
  const payloadError = validatePayload(payloadFormat, payload)
    ?? (maxPayload != null && bytes > maxPayload ? 'Reduce the payload to fit the server limit.' : undefined);
  const emptyKeyError = headers.some((h) => h.key.trim() === '');
  const normalizedKeys = headers
    .map((h) => h.key.trim().toLowerCase())
    .filter((key) => key.length > 0);
  const duplicateKeys = new Set(normalizedKeys.filter((key, index) => normalizedKeys.indexOf(key) !== index));
  const duplicateKeyError = duplicateKeys.size > 0;
  const subjectError = subject.length > 0 ? validateNatsSubject(subject, 'Subject') : null;
  const replyToError = validateOptionalNatsSubject(replyTo, 'Reply-To');

  const isSubmitDisabled =
    disabled || !subject || !!subjectError || !!replyToError || publishMutation.isPending || !!payloadError || emptyKeyError || duplicateKeyError;

  const addHeader = () =>
    setHeaders((prev) => [...prev, { id: crypto.randomUUID(), key: '', value: '' }]);

  const removeHeader = (id: string) =>
    setHeaders((prev) => prev.filter((h) => h.id !== id));

  const updateHeader = (id: string, change: Partial<HeaderRow>) =>
    setHeaders((prev) => prev.map((h) => (h.id === id ? { ...h, ...change } : h)));

  const handlePublish = () => {
    if (isSubmitDisabled) return;
    setShowSuccess(false);
    setShowError(false);

    const headersMap: Record<string, string> = {};
    for (const h of headers) {
      const key = h.key.trim();
      if (key) headersMap[key] = h.value;
    }

    const request: PublishRequest = {
      subject,
      payload: payload || undefined,
      payloadFormat,
      headers: headersMap,
      replyTo: replyTo || undefined,
    };

    publishMutation.mutate(request, {
      onSuccess: () => setShowSuccess(true),
      onError: () => setShowError(true),
    });
  };

  return (
    <Stack>
      <TextInput
        label="Subject"
        placeholder="e.g. orders.created"
        value={subject}
        onChange={(e) => setSubject(e.currentTarget.value)}
        error={subjectError ?? undefined}
        required
      />

      <div>
        <Text id={formatLabel} size="sm" fw={500} mb={4}>
          Payload Format
        </Text>
        <SegmentedControl
          aria-labelledby={formatLabel}
          orientation={narrow ? 'vertical' : 'horizontal'}
          value={payloadFormat}
          onChange={(v) => setPayloadFormat(v as PayloadFormat)}
          data={[
            { label: 'Plain Text', value: 'PlainText' },
            { label: 'JSON', value: 'Json' },
            { label: 'Hex Bytes', value: 'HexBytes' },
          ]}
          fullWidth
        />
      </div>

      <Textarea
        label="Payload"
        description={maxPayload == null ? `${bytes.toLocaleString()} bytes` : `${bytes.toLocaleString()} of ${maxPayload.toLocaleString()} bytes`}
        placeholder={payloadPlaceholders[payloadFormat]}
        value={payload}
        onChange={(e) => setPayload(e.currentTarget.value)}
        minRows={3}
        error={payloadError}
      />

      <TextInput
        label="Reply-To (optional)"
        placeholder="e.g. orders.reply"
        value={replyTo}
        onChange={(e) => setReplyTo(e.currentTarget.value)}
        error={replyToError ?? undefined}
      />

      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={500}>
            Headers
          </Text>
          <Button
            variant="subtle"
            size="xs"
            leftSection={<IconPlus size={14} />}
            onClick={addHeader}
          >
            Add Header
          </Button>
        </Group>

        {headers.map((h, index) => (
          <Group key={h.id} gap="xs" align="flex-start">
            <TextInput
              label={`Header ${index + 1} key`}
              placeholder="Key"
              required
              value={h.key}
              onChange={(e) => updateHeader(h.id, { key: e.currentTarget.value, touched: true })}
              onBlur={() => updateHeader(h.id, { touched: true })}
              error={h.touched ? headerError(h.key, duplicateKeys) : undefined}
              flex={1}
              miw={0}
            />
            <TextInput
              label={`Header ${index + 1} value`}
              placeholder="Value"
              value={h.value}
              onChange={(e) => updateHeader(h.id, { value: e.currentTarget.value, touched: true })}
              flex={1}
              miw={0}
            />
            <ActionIcon
              color="red"
              variant="subtle"
              onClick={() => removeHeader(h.id)}
              aria-label={`Remove header ${index + 1}`}
              size={44}
              mt="lg"
            >
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}
      </Stack>

      <Text id={publishHint} size="sm" style={{ overflowWrap: 'anywhere' }}>
        This publishes a live message{subject && <> to <strong>{subject}</strong></>} in <strong>{environment}</strong>.
        Subscribers may process it immediately and change data.
      </Text>
      <Button aria-describedby={publishHint} onClick={handlePublish} loading={publishMutation.isPending} disabled={isSubmitDisabled}>
        Publish live message
      </Button>

      {showSuccess && (
        <Notification
          icon={<IconCheck size={18} />}
          color="green"
          closeButtonProps={{ 'aria-label': 'Dismiss success message' }}
          onClose={() => setShowSuccess(false)}
        >
          Message published successfully.
        </Notification>
      )}

      {showError && (
        <Notification
          icon={<IconX size={18} />}
          color="red"
          title="Publish failed"
          closeButtonProps={{ 'aria-label': 'Dismiss error message' }}
          onClose={() => setShowError(false)}
        >
          {publishMutation.error?.message} Check whether subscribers received the message before publishing again.
        </Notification>
      )}
    </Stack>
  );
}
