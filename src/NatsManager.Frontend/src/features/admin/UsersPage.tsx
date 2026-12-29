import { IconTrash, IconUserOff } from '@tabler/icons-react';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingRows } from '../../shared/LoadingRows';
import { ActionRow } from '../../shared/ActionRow';
import { useState } from 'react';
import { modals } from '@mantine/modals';
import { Title, Table, Badge, Stack, Group, Button, TextInput, PasswordInput, Modal, ActionIcon, Select, Text } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useUsers, useRoles, useUserRoles, useCreateUser, useDeactivateUser, useAssignRole, useRevokeRole } from './hooks/useAdmin';
import type { Role, User } from './types';
import { formatDate, formatDateTime } from '../../shared/formatting';
import { validatePassword } from '../../shared/validation';

export default function UsersPage() {
  const { data: users, isLoading } = useUsers();
  const { data: roles } = useRoles();
  const createMutation = useCreateUser();
  const deactivateMutation = useDeactivateUser();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User>();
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

  const handleCreate = createForm.onSubmit((values) => {
    createMutation.mutate({ username: values.username, displayName: values.displayName, password: values.password }, {
      onSuccess: () => { setCreateOpen(false); createForm.reset(); },
    });
  });

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Users</Title>
        <Button onClick={() => setCreateOpen(true)}>Create User</Button>
      </Group>

      <ResourceTable minWidth={740}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Username</Table.Th>
            <Table.Th>Display Name</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Last Login</Table.Th>
            <Table.Th w={92}>Actions</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={6} />}
          {users?.map((user) => (
            <ActionRow key={user.id} label={`Manage roles for ${user.username}`} onActivate={() => setSelectedUser(user)}>
              <Table.Td>{user.username}</Table.Td>
              <Table.Td>{user.displayName}</Table.Td>
              <Table.Td>{user.isActive ? 'Active' : <Badge color="red">Inactive</Badge>}</Table.Td>
              <Table.Td>{formatDateTime(user.lastLoginAt, 'Never')}</Table.Td>
              <Table.Td>
                {user.isActive && (
                  <ActionIcon
                    aria-label={`Deactivate ${user.username}`}
                    color="red"
                    variant="subtle"
                    disabled={deactivateMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      modals.openConfirmModal({
                        title: 'Deactivate user',
                        children: <Text size="sm">Deactivate &quot;{user.username}&quot; across all environments?</Text>,
                        labels: { confirm: 'Deactivate', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => deactivateMutation.mutate(user.id),
                      });
                    }}
                  ><IconUserOff size={16} /></ActionIcon>
                )}
              </Table.Td>
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>

      {selectedUser && <UserRoleManager user={selectedUser} roles={roles ?? []} onClose={() => setSelectedUser(undefined)} />}

      <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title="Create User">
        <form onSubmit={handleCreate}>
          <Stack>
            <TextInput label="Username" required {...createForm.getInputProps('username')} />
            <TextInput label="Display Name" required {...createForm.getInputProps('displayName')} />
            <PasswordInput label="Password" required {...createForm.getInputProps('password')} />
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}

function UserRoleManager({ user, roles, onClose }: { readonly user: User; readonly roles: Role[]; readonly onClose: () => void }) {
  const userId = user.id;
  const { data: userRoles, isLoading } = useUserRoles(userId);
  const assignMutation = useAssignRole();
  const revokeMutation = useRevokeRole();
  const [selectedRole, setSelectedRole] = useState<string | null>(null);

  const handleAssign = () => {
    if (!selectedRole) return;
    assignMutation.mutate({ userId, roleId: selectedRole }, {
      onSuccess: () => setSelectedRole(null),
    });
  };

  return (
    <Modal opened onClose={onClose} title="Manage User Roles" size="lg">
      <Stack>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Role</Table.Th>
              <Table.Th>Scope</Table.Th>
              <Table.Th>Assigned</Table.Th>
              <Table.Th w={92}>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {isLoading && <LoadingRows columns={4} rows={2} />}
            {userRoles?.map((userRole) => (
              <Table.Tr key={userRole.assignmentId}>
                <Table.Td>{userRole.roleName}</Table.Td>
                <Table.Td>{userRole.environmentId ? `Env: ${userRole.environmentId.slice(0, 8)}...` : 'Global'}</Table.Td>
                <Table.Td>{formatDate(userRole.assignedAt)}</Table.Td>
                <Table.Td>
                  <ActionIcon
                    aria-label={`Revoke ${userRole.roleName} from ${user.username}`}
                    color="red"
                    variant="subtle"
                    disabled={revokeMutation.isPending}
                    onClick={() => modals.openConfirmModal({
                      title: 'Revoke role',
                      children: (
                        <Text size="sm">
                          Revoke &quot;{userRole.roleName}&quot; from &quot;{user.username}&quot;{' '}
                          {userRole.environmentId ? `in environment ${userRole.environmentId}` : 'globally'}?
                        </Text>
                      ),
                      labels: { confirm: 'Revoke', cancel: 'Cancel' },
                      confirmProps: { color: 'red' },
                      onConfirm: () => revokeMutation.mutate({ userId, assignmentId: userRole.assignmentId }),
                    })}
                  ><IconTrash size={16} /></ActionIcon>
                </Table.Td>
              </Table.Tr>
            ))}
            {userRoles?.length === 0 && <Table.Tr><Table.Td colSpan={4}><Text c="dimmed" ta="center">No roles assigned</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
        <Group>
          <Select disabled={isLoading} placeholder="Select role" data={roles.map(role => ({ value: role.id, label: role.name }))} value={selectedRole} onChange={setSelectedRole} style={{ flex: 1 }} />
          <Button onClick={handleAssign} disabled={isLoading || !selectedRole} loading={assignMutation.isPending}>Assign</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
