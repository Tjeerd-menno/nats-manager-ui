import { LoadError } from '../../shared/LoadError';
import { showError, showSuccess } from '../../shared/notifications';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { useEnvironmentChoices } from '../environments/hooks/useEnvironmentChoices';
import { useEnvironments } from '../environments/hooks/useEnvironments';
import { IconDotsVertical, IconTrash, IconUserOff } from '@tabler/icons-react';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingRows } from '../../shared/LoadingRows';
import { useRowActivation } from '../../shared/useRowActivation';
import { useRef, useState } from 'react';
import { modals } from '@mantine/modals';
import { Alert, Checkbox, Title, Table, Badge, Stack, SimpleGrid, Group, Button, TextInput, PasswordInput, Modal, Menu, ActionIcon, Select, Text } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useUsers, useRoles, useUserRoles, useCreateUser, useDeactivateUser, useAssignRole, useRevokeRole } from './hooks/useAdmin';
import type { User } from './types';
import { formatDate, formatDateTime } from '../../shared/formatting';
import { validatePassword } from '../../shared/validation';

export default function UsersPage() {
  const { data: users, isLoading, error, refetch, dataUpdatedAt } = useUsers();
  const compact = useMediaQuery('(max-width: 65em)');
  const createMutation = useCreateUser();
  const deactivateMutation = useDeactivateUser();
  const [createOpen, setCreateOpen] = useState(false);
  const createForm = useForm({
    initialValues: {
      username: '',
      displayName: '',
      password: '',
    },
    validate: {
      username: (value) => {
        const trimmed = value.trim();
        if (trimmed.length === 0) return 'Username is required';
        if (trimmed.length > 100) return 'Username must be 100 characters or fewer';
        return null;
      },
      displayName: (value) => {
        const trimmed = value.trim();
        if (trimmed.length === 0) return 'Display name is required';
        if (trimmed.length > 200) return 'Display name must be 200 characters or fewer';
        return null;
      },
      password: validatePassword,
    },
  });

  function closeCreate() {
    setCreateOpen(false);
    createForm.reset();
    createMutation.reset();
  }

  const handleCreate = createForm.onSubmit((values) => {
    if (createMutation.isPending) return;
    createMutation.mutate({ username: values.username, displayName: values.displayName, password: values.password }, {
      onSuccess: () => {
        showSuccess(`Created user ${values.username}.`);
        closeCreate();
      },
    });
  });

  return (
    <Stack>
      <Group justify="space-between">
        <Stack gap={0}>
          <Title order={1} size="h2">Users</Title>
          <Text size="sm" c="dimmed">All environments</Text>
        </Stack>
        <Button onClick={() => setCreateOpen(true)}>Create User</Button>
      </Group>

      {error && <LoadError resource="users" retry={refetch} error={error} dataUpdatedAt={dataUpdatedAt} />}
      <ResourceTable minWidth={compact ? 0 : 740}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Username</Table.Th>
            {!compact && <>
              <Table.Th>Display Name</Table.Th>
              <Table.Th>Status</Table.Th>
              <Table.Th>Last Login</Table.Th>
            </>}
            <Table.Th style={{ width: 'min(46%, 8.5rem)' }} ta="right">Actions</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={compact ? 2 : 5} />}
          {users?.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              compact={compact}
              userUnavailable={!!error || (deactivateMutation.isPending && deactivateMutation.variables === user.id)}
              canDeactivate={!deactivateMutation.isPending && !error}
              onDeactivate={() => deactivateMutation.mutate(user.id, {
                onSuccess: () => showSuccess(`Deactivated ${user.username}.`),
                onError: () => showError(`Could not deactivate ${user.username}. Check their status and retry.`),
              })}
            />
          ))}
        </Table.Tbody>
      </ResourceTable>

      <Modal
        opened={createOpen}
        onClose={() => { if (!createMutation.isPending) closeCreate(); }}
        withCloseButton={!createMutation.isPending}
        title="Create User"
      >
        <form onSubmit={handleCreate}>
          <Stack>
            <Text size="sm">All environments share this account. Assign roles separately after creation.</Text>
            <TextInput disabled={createMutation.isPending} label="Username" required {...createForm.getInputProps('username')} />
            <TextInput disabled={createMutation.isPending} label="Display Name" required {...createForm.getInputProps('displayName')} />
            <PasswordInput
              disabled={createMutation.isPending}
              label="Password"
              description="Use 12–256 characters with uppercase and lowercase letters, a digit and a special character."
              autoComplete="new-password"
              required
              {...createForm.getInputProps('password')}
            />
            {createMutation.isError && (
              <Alert color="red">Could not create this user. Check the username and password, then retry.</Alert>
            )}
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}

function UserRow({ user, compact, userUnavailable, canDeactivate, onDeactivate }: {
  readonly user: User;
  readonly compact: boolean;
  readonly userUnavailable: boolean;
  readonly canDeactivate: boolean;
  readonly onDeactivate: () => void;
}) {
  const [rolesOpen, setRolesOpen] = useState(false);
  const rolesButton = useRef<HTMLButtonElement>(null);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const openRoles = () => setRolesOpen(true);
  const activation = useRowActivation(openRoles);

  function confirmDeactivation() {
    actionsButton.current?.focus();
    modals.openConfirmModal({
      title: 'Deactivate user',
      children: <Text size="sm" style={{ overflowWrap: 'anywhere' }}>Deactivate &quot;<bdi>{user.username}</bdi>&quot; across all environments?</Text>,
      labels: { confirm: 'Deactivate', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: onDeactivate,
    });
  }

  return (
    <>
      <Table.Tr style={{ cursor: 'pointer' }} {...activation}>
        <UserCells user={user} compact={compact} />
        <Table.Td px={6}>
          <Group gap={4} justify="flex-end">
            <Button ref={rolesButton} variant="light" size="compact-sm" px={8}
              aria-label={`Manage roles for ${user.username}`} onClick={openRoles}>
              Roles
            </Button>
            {user.isActive && (
              <Menu position="bottom-end" returnFocus>
                <Menu.Target>
                  <ActionIcon ref={actionsButton} size={compact ? 44 : 'md'} variant="subtle" color="gray"
                    aria-label={`More actions for ${user.username}`} disabled={!canDeactivate}>
                    <IconDotsVertical size={16} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown maw="calc(100vw - 1rem)">
                  <Menu.Item c="var(--mantine-color-red-light-color)" leftSection={<IconUserOff size={16} />} mih={44}
                    style={{ overflowWrap: 'anywhere' }}
                    disabled={!canDeactivate} onClick={confirmDeactivation}>
                    Deactivate <bdi>{user.username}</bdi>
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Table.Td>
      </Table.Tr>
      {rolesOpen && (
        <UserRoleManager
          user={user}
          userUnavailable={userUnavailable}
          onClose={() => {
            setRolesOpen(false);
            rolesButton.current?.focus();
          }}
        />
      )}
    </>
  );
}

function UserCells({ user, compact }: { readonly user: User; readonly compact: boolean }) {
  const status = user.isActive ? 'Active' : <Badge color="red">Inactive</Badge>;
  const lastLogin = formatDateTime(user.lastLoginAt, 'Never');
  if (compact) {
    return (
      <Table.Td>
        <Text className="resource-name" fw={500}>{user.username}</Text>
        <Group gap={6}><Text size="sm">{user.displayName}</Text>{status}</Group>
        <Text size="sm" c="dimmed">Last login {lastLogin}</Text>
      </Table.Td>
    );
  }
  return (
    <>
      <Table.Td>{user.username}</Table.Td>
      <Table.Td>{user.displayName}</Table.Td>
      <Table.Td>{status}</Table.Td>
      <Table.Td>{lastLogin}</Table.Td>
    </>
  );
}

function UserRoleManager({ user, userUnavailable, onClose }: {
  readonly user: User;
  readonly userUnavailable: boolean;
  readonly onClose: () => void;
}) {
  const compact = useMediaQuery('(max-width: 34em)');
  const userId = user.id;
  const assignments = useUserRoles(userId);
  const { data: userRoles, isLoading } = assignments;
  const roles = useRoles();
  const [scope, setScope] = useState<string | null>(null);
  const [scopeSearch, setScopeSearch] = useState('');
  const [search] = useDebouncedValue(scopeSearch, 250);
  const known = useEnvironmentChoices([
    scope === 'global' ? null : scope,
    ...(userRoles?.map(item => item.environmentId) ?? []),
  ]);
  const environments = useEnvironments({ pageSize: 100, search: search || undefined });
  const choices = new Map(known.map(env => [env.id, env]));
  for (const env of environments.data?.data.items ?? []) choices.set(env.id, env);
  const scopeOptions = [
    { value: 'global', label: 'Global (all environments)' },
    ...Array.from(choices.values(), env => ({ value: env.id, label: env.isProduction ? `${env.name} (PROD)` : env.name })),
  ];
  const assignMutation = useAssignRole();
  const revokeMutation = useRevokeRole();
  const [globalConfirmed, setGlobalConfirmed] = useState(false);
  const [selectedRole, setSelectedRole] = useState<string | null>(null);

  const role = roles.data?.find(item => item.id === selectedRole);
  const target = scopeOptions.find(option => option.value === scope);
  const busy = assignMutation.isPending || revokeMutation.isPending;
  const duplicate = userRoles?.some(item => item.roleId === selectedRole && (item.environmentId ?? 'global') === scope);
  const canAssign = !busy && !duplicate && !userUnavailable && user.isActive
    && assignments.isSuccess && roles.isSuccess && environments.isSuccess
    && !assignments.isFetching && !roles.isFetching && !environments.isFetching
    && (scope !== 'global' || globalConfirmed);
  const handleAssign = () => {
    if (!role || !target || !canAssign) return;
    setGlobalConfirmed(false);
    assignMutation.mutate({ userId, roleId: role.id, environmentId: target.value === 'global' ? undefined : target.value }, {
      onSuccess: () => {
        showSuccess(`Assigned ${role.name} to ${user.username} · ${target.label}.`);
        setSelectedRole(null);
        setScope(null);
      },
    });
  };

  return (
    <Modal
      opened
      onClose={() => { if (!busy) onClose(); }}
      withCloseButton={!busy}
      title={<Text component="span" fw={500} style={{ overflowWrap: 'anywhere' }}>Manage roles for <bdi>{user.username}</bdi></Text>}
      size="lg"
    >
      <Stack>
        {userUnavailable && <Alert color="yellow">Wait for the user list to refresh before changing access.</Alert>}
        {!user.isActive && <Alert color="yellow">Inactive users cannot receive new roles.</Alert>}
        {assignments.error && (
          <LoadError resource={`roles for ${user.username}`} error={assignments.error} retry={assignments.refetch} dataUpdatedAt={assignments.dataUpdatedAt} />
        )}
        <ResourceTable minWidth={compact ? 0 : 460}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Role</Table.Th>
              {!compact && <Table.Th>Scope</Table.Th>}
              {!compact && <Table.Th>Assigned</Table.Th>}
              <Table.Th w={compact ? 76 : 92}>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {isLoading && <LoadingRows columns={compact ? 2 : 4} rows={2} />}
            {userRoles?.map((userRole) => {
              const scopeName = userRole.environmentId ? choices.get(userRole.environmentId)?.name ?? userRole.environmentId : 'Global';
              const scopeLabel = userRole.environmentId ? `in ${scopeName}` : 'globally';
              const assignment = `${userRole.roleName} from ${user.username} ${scopeLabel}`;
              return (
                <Table.Tr key={userRole.assignmentId}>
                  <Table.Td>
                    {userRole.roleName}
                    {compact && <Text size="sm">{scopeName} · {formatDate(userRole.assignedAt)}</Text>}
                  </Table.Td>
                  {!compact && <Table.Td>{scopeName}</Table.Td>}
                  {!compact && <Table.Td>{formatDate(userRole.assignedAt)}</Table.Td>}
                  <Table.Td>
                    <ActionIcon
                      size={compact ? 44 : 'md'}
                      aria-label={`Revoke ${assignment}`}
                      color="red"
                      variant="subtle"
                      disabled={busy || userUnavailable || !assignments.isSuccess || assignments.isFetching}
                      onClick={() => modals.openConfirmModal({
                        title: 'Revoke role',
                        children: (
                          <Text size="sm">
                            Revoke &quot;{userRole.roleName}&quot; from &quot;{user.username}&quot;{' '}
                            {userRole.environmentId ? `in environment ${scopeName}` : 'globally'}?
                          </Text>
                        ),
                        labels: { confirm: 'Revoke', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => revokeMutation.mutate({ userId, assignmentId: userRole.assignmentId }, {
                          onSuccess: () => showSuccess(`Revoked ${assignment}.`),
                          onError: () => showError(`Could not revoke ${userRole.roleName} from ${user.username}. Check their roles and retry.`),
                        }),
                      })}
                    ><IconTrash size={16} /></ActionIcon>
                  </Table.Td>
                </Table.Tr>
              );
            })}
            {userRoles?.length === 0 && <Table.Tr><Table.Td colSpan={compact ? 2 : 4}><Text c="dimmed" ta="center">No roles assigned</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </ResourceTable>
        {roles.error && <LoadError resource="available roles" error={roles.error} retry={roles.refetch} />}
        {environments.error && <LoadError resource="assignment scopes" error={environments.error} retry={environments.refetch} />}
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select
            label="Role"
            placeholder="Select role"
            disabled={roles.isLoading || busy}
            data={roles.data?.map(item => ({ value: item.id, label: item.name })) ?? []}
            value={selectedRole}
            onChange={value => { setSelectedRole(value); setGlobalConfirmed(false); }}
          />
          <Select
            label="Assignment scope"
            placeholder="Choose scope"
            disabled={busy}
            data={scopeOptions}
            value={scope}
            onChange={value => { setScope(value); setGlobalConfirmed(false); }}
            onSearchChange={value => setScopeSearch(known.length >= 100 && !scopeOptions.some(option => option.label === value) ? value : '')}
            nothingFoundMessage={environments.isFetching ? 'Searching environments…' : 'No matching environments'}
            searchable
          />
        </SimpleGrid>
        {duplicate && <Text role="status" size="sm">This role is already assigned in the selected scope.</Text>}
        {scope === 'global' && role && !duplicate && (
          <Checkbox
            checked={globalConfirmed}
            disabled={busy}
            onChange={event => setGlobalConfirmed(event.currentTarget.checked)}
            label={<>Assign the <bdi>{role.name}</bdi> role to <bdi>{user.username}</bdi> across all environments</>}
          />
        )}
        {assignMutation.isError && (
          <Alert color="red">Could not assign this role to {user.username}. Check the role and scope, then retry.</Alert>
        )}
        <Button onClick={handleAssign} disabled={!canAssign || !role || !target} loading={assignMutation.isPending}>
          {scope === 'global' ? 'Assign globally' : 'Assign'}
        </Button>
      </Stack>
    </Modal>
  );
}
