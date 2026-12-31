import { useEffect } from 'react';
import { isAxiosError } from 'axios';
import { Alert, Modal, TextInput, Select, Switch, Textarea, Button, Group, NumberInput, Divider } from '@mantine/core';
import { LoadError } from '../../../shared/LoadError';
import { LoadingState } from '../../../shared/LoadingState';
import { useForm } from '@mantine/form';
import { useRegisterEnvironment, useUpdateEnvironment, useEnvironment } from '../hooks/useEnvironments';
import type { CredentialType, EnvironmentListItem } from '../types';
import { ROLES } from '../../auth/roles';
import { useAuth } from '../../auth/useAuth';

interface EnvironmentFormProps {
  opened: boolean;
  onClose: () => void;
  environment?: EnvironmentListItem | null;
}

interface FormValues {
  name: string;
  description: string;
  serverUrl: string;
  credentialType: CredentialType;
  token: string;
  username: string;
  password: string;
  nkeyFile: string;
  credsFile: string;
  isProduction: boolean;
  isEnabled: boolean;
  monitoringUrl: string;
  monitoringPollingIntervalSeconds: number | '';
}

const emptyCredentials = { token: '', username: '', password: '', nkeyFile: '', credsFile: '' };

const initialValues: FormValues = {
  name: '',
  description: '',
  serverUrl: '',
  credentialType: 'None',
  ...emptyCredentials,
  isProduction: false,
  isEnabled: true,
  monitoringUrl: '',
  monitoringPollingIntervalSeconds: '',
};

const credentialTypeOptions: { value: CredentialType; label: string }[] = [
  { value: 'None', label: 'None' },
  { value: 'Token', label: 'Token' },
  { value: 'UserPassword', label: 'User/Password' },
  { value: 'NKey', label: 'NKey' },
  { value: 'CredsFile', label: 'Credentials File' },
];

const allowedServerSchemes = new Set(['nats', 'tls', 'ws', 'wss']);
const serverUrlValidationMessage = 'Server URL must use nats://, tls://, ws://, or wss://. Use nats:// for standard TCP NATS endpoints.';

function normalizeServerUrl(value: string): string {
  return value.split(',').map((s) => s.trim()).filter(Boolean).join(',');
}

function validateServerUrl(value: string): string | null {
  const normalized = normalizeServerUrl(value);
  if (normalized.length === 0) return 'Server URL is required';

  const urls = normalized.split(',');
  for (const rawUrl of urls) {
    try {
      const url = new URL(rawUrl);
      const scheme = url.protocol.replace(':', '');
      if (!allowedServerSchemes.has(scheme) || url.hostname.length === 0) {
        return serverUrlValidationMessage;
      }
    } catch {
      return serverUrlValidationMessage;
    }
  }

  return null;
}

function revealSaveError(node: HTMLDivElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' });
}

export function EnvironmentForm({ opened, onClose, environment }: Readonly<EnvironmentFormProps>) {
  const registerMutation = useRegisterEnvironment();
  const updateMutation = useUpdateEnvironment();
  const isEditing = !!environment;
  const { hasRole } = useAuth();
  const { data: envDetail, error, refetch, isLoading } = useEnvironment(opened ? environment?.id : undefined);
  const canEditAdminFields = isEditing ? envDetail?.canManageAdminSettings : hasRole(ROLES.Administrator);

  const form = useForm<FormValues>({
    initialValues,
    validate: {
      name: (value) => (value.trim().length === 0 ? 'Name is required' : null),
      serverUrl: validateServerUrl,
      username: (value, values) => (values.credentialType === 'UserPassword' && value.trim().length === 0 ? 'Username is required' : null),
      password: (value, values) => (values.credentialType === 'UserPassword' && value.trim().length === 0 ? 'Password is required' : null),
      token: (value, values) => (values.credentialType === 'Token' && value.trim().length === 0 ? 'Token is required' : null),
      nkeyFile: (value, values) => (values.credentialType === 'NKey' && value.trim().length === 0 ? 'NKey seed or file path is required' : null),
      credsFile: (value, values) => (values.credentialType === 'CredsFile' && value.trim().length === 0 ? 'Credentials file path is required' : null),
      monitoringUrl: (value) => {
        if (!value || value.trim().length === 0) return null;
        try {
          const url = new URL(value);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Monitoring URL must use http:// or https://';
        } catch {
          return 'Monitoring URL must be a valid http:// or https:// URL';
        }
        return null;
      },
      monitoringPollingIntervalSeconds: (value) => {
        if (value === '' || value === undefined || value === null) return null;
        const n = Number(value);
        if (n < 5 || n > 300) return 'Polling interval must be between 5 and 300 seconds';
        return null;
      },
    },
  });

  // Health checks update the detail timestamps even when no editable setting changed.
  const environmentId = environment?.id;
  const {
    name, description, serverUrl, credentialType, isProduction, isEnabled,
    monitoringUrl, monitoringPollingIntervalSeconds,
  } = opened && environmentId && envDetail ? envDetail : initialValues;
  const { setValues, resetDirty, clearErrors } = form;

  useEffect(() => {
    clearErrors();
    setValues({
      ...initialValues,
      name, description: description ?? '', serverUrl, credentialType, isProduction, isEnabled,
      monitoringUrl: monitoringUrl ?? '',
      monitoringPollingIntervalSeconds: monitoringPollingIntervalSeconds ?? '',
    });
    resetDirty();
  }, [
    opened, environmentId, name, description, serverUrl, credentialType, isProduction, isEnabled,
    monitoringUrl, monitoringPollingIntervalSeconds, setValues, resetDirty, clearErrors,
  ]);

  if (isEditing && (error || !envDetail)) {
    return (
      <Modal opened={opened} onClose={onClose} title="Edit Environment" size="lg">
        {isLoading
          ? <LoadingState view="environment" message="Loading environment settings…" />
          : <LoadError resource="environment settings" error={error} retry={refetch} />}
      </Modal>
    );
  }

  const saving = form.submitting || registerMutation.isPending || updateMutation.isPending;
  function cancel() {
    if (saving) return;
    form.reset();
    onClose();
  }

  function buildCredential(values: FormValues): string | undefined {
    switch (values.credentialType) {
      case 'Token': return values.token || undefined;
      case 'UserPassword': return values.username && values.password ? `${values.username}:${values.password}` : undefined;
      case 'NKey': return values.nkeyFile || undefined;
      case 'CredsFile': return values.credsFile || undefined;
      default: return undefined;
    }
  }

  const handleSubmit = form.onSubmit(async (values) => {
    if (saving) return;
    const request = {
      name: values.name,
      description: values.description || undefined,
      serverUrl: normalizeServerUrl(values.serverUrl),
      credentialType: values.credentialType,
      credential: buildCredential(values),
      isProduction: values.isProduction,
      monitoringUrl: values.monitoringUrl || null,
      monitoringPollingIntervalSeconds: values.monitoringPollingIntervalSeconds !== '' ? Number(values.monitoringPollingIntervalSeconds) : null,
    };
    try {
      if (isEditing) {
        await updateMutation.mutateAsync({ ...request, id: environment.id, isEnabled: values.isEnabled });
      } else {
        await registerMutation.mutateAsync(request);
      }
    } catch (error) {
      const forbidden = isAxiosError(error) && error.response?.status === 403;
      form.setFieldError('save', forbidden
        ? 'Permission denied. Ask an administrator to change production status or the monitoring URL, or undo those changes and try again.'
        : 'Could not save this environment. Check your settings and try again.');
      return;
    } finally {
      // Release mutation variables and HTTP errors containing the submitted credential.
      if (isEditing) updateMutation.reset();
      else registerMutation.reset();
    }
    form.reset();
    onClose();
  }, errors => {
    const first = Object.keys(errors)[0];
    if (!first) return;
    const field = form.getInputNode(first);
    field?.focus();
    field?.scrollIntoView?.({ block: 'center' });
  });

  return (
    <Modal
      opened={opened}
      onClose={cancel}
      withCloseButton={!saving}
      title={isEditing ? 'Edit Environment' : 'Register Environment'}
      size="lg"
      styles={{
        content: { display: 'flex', flexDirection: 'column' },
        body: { display: 'grid', minHeight: 0, padding: 0 },
      }}
    >
      <form className="environment-form" onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateRows: 'minmax(5rem, 1fr) auto', minHeight: 0 }}>
        <fieldset disabled={saving} style={{
          margin: 0, padding: '0 16px 16px', border: 0, minWidth: 0, minHeight: 0, overflowY: 'auto',
          display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--mantine-spacing-md)',
        }}>
          <TextInput
            label="Name"
            maxLength={100}
            placeholder="production-us-east"
            required
            {...form.getInputProps('name')}
          />
          <Textarea
            label="Description"
            maxLength={500}
            {...form.getInputProps('description')}
          />
          <TextInput
            label="Server URL"
            maxLength={2048}
            placeholder="nats://localhost:4222"
            description="Use nats:// for Aspire TCP endpoints, keeping the same host and port."
            required
            {...form.getInputProps('serverUrl')}
          />
          <Select
            label="Credential Type"
            description={form.values.credentialType !== 'None' && (
              <>
                {isEditing && 'Re-enter the credential or provide a replacement. '}
                Switching types clears what you entered.
              </>
            )}
            data={credentialTypeOptions}
            allowDeselect={false}
            value={form.values.credentialType}
            onChange={(value) => {
              const type = credentialTypeOptions.find(option => option.value === value)?.value;
              if (!type || type === form.values.credentialType) return;
              form.setValues({ ...emptyCredentials, credentialType: type });
              for (const field of Object.keys(emptyCredentials)) form.clearFieldError(field);
            }}
          />
          {isEditing && envDetail && envDetail.credentialType !== 'None' && form.values.credentialType === 'None' && (
            <Alert color="orange">Updating {envDetail.name} will remove its saved credential.</Alert>
          )}
          {form.values.credentialType === 'Token' && (
            <TextInput
              label="Token"
              type="password"
              autoComplete="new-password"
              {...form.getInputProps('token')}
            />
          )}
          {form.values.credentialType === 'UserPassword' && (
            <>
              <TextInput
                label="Username"
                placeholder="nats-user"
                {...form.getInputProps('username')}
              />
              <TextInput
                label="Password"
                type="password"
                autoComplete="new-password"
                {...form.getInputProps('password')}
              />
            </>
          )}
          {form.values.credentialType === 'NKey' && (
            <TextInput
              label="NKey Seed or File Path"
              type="password"
              autoComplete="new-password"
              placeholder="/path/to/nkey.seed"
              {...form.getInputProps('nkeyFile')}
            />
          )}
          {form.values.credentialType === 'CredsFile' && (
            <TextInput
              label="Credentials File Path"
              placeholder="/path/to/creds.jwt"
              {...form.getInputProps('credsFile')}
            />
          )}
          <Switch
            label="Production environment"
            description={canEditAdminFields ? 'Enables additional safeguards for destructive operations' : 'Only administrators can change production status'}
            disabled={!canEditAdminFields}
            {...form.getInputProps('isProduction', { type: 'checkbox' })}
          />
          {isEditing && (
            <Switch
              label="Enabled"
              {...form.getInputProps('isEnabled', { type: 'checkbox' })}
            />
          )}
          <Divider label="Monitoring (optional)" labelPosition="left" />
          <TextInput
            label="Monitoring URL"
            placeholder="http://localhost:8222"
            description={canEditAdminFields ? undefined : 'Only administrators can set the monitoring URL'}
            disabled={!canEditAdminFields}
            {...form.getInputProps('monitoringUrl')}
          />
          <NumberInput
            label="Polling Interval (seconds)"
            placeholder="30"
            description="5–300 seconds"
            min={5}
            max={300}
            {...form.getInputProps('monitoringPollingIntervalSeconds')}
          />
          {form.errors.save && (
            <Alert color="red" ref={revealSaveError}>{form.errors.save}</Alert>
          )}
        </fieldset>
        <Group justify="flex-end" gap="xs" style={{ padding: 16, borderTop: '1px solid var(--mantine-color-default-border)' }}>
          <Button variant="subtle" type="button" onClick={cancel} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>
            {isEditing ? 'Update' : 'Register'}
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
