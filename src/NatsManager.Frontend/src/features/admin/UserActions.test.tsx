import { ModalsProvider } from '@mantine/modals';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import UsersPage from './UsersPage';

afterEach(() => vi.restoreAllMocks());

function renderUsers(environmentId: string | null = null, many = false) {
  vi.spyOn(apiClient, 'get').mockImplementation(async (url, config) => {
    if (many && url.startsWith('/environments')) {
      const extra = { id: 'env-101', name: 'South' };
      if (url === '/environments/env-101') return { data: extra };
      const search = (config?.params as { search?: string } | undefined)?.search;
      const items = search ? [extra] : Array.from({ length: 100 }, (_, i) => ({ id: `env-${i}`, name: `West ${i}` }));
      return { headers: {}, data: { items, hasNext: !search } };
    }
    if (url === '/environments') return { headers: {}, data: { items: [{ id: 'env-1', name: 'West' }] } };
    if (url === '/access-control/roles') return { data: [{ id: 'r-1', name: 'Operator' }] };
    if (url === '/access-control/users') return { data: [{ id: 'u-1', username: 'operator', isActive: true }] };
    if (url === '/access-control/users/u-1/roles') {
      return { data: [{ assignmentId: 'assignment-2', roleName: 'Viewer', environmentId, assignedAt: '2026-03-01' }] };
    }
    return { data: [] };
  });
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({});
  renderWithProviders(<ModalsProvider><UsersPage /></ModalsProvider>);
  return remove;
}

it.each([null, 'env-1', 'env-123456789'])('confirms user, role and scope before revoking access (%s)', async (scope) => {
  const user = userEvent.setup();
  const remove = renderUsers(scope);
  await user.click(await screen.findByText('operator'));
  const row = await screen.findByRole('row', { name: /Viewer/ });
  const scopeName = scope === 'env-1' ? 'West' : scope;
  const button = await within(row).findByRole('button', { name: `Revoke Viewer from operator ${scopeName ? `in ${scopeName}` : 'globally'}` });
  await user.click(button);
  expect(remove).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog', { name: /revoke/i });
  expect(dialog).toHaveTextContent('operator');
  expect(dialog).toHaveTextContent('Viewer');
  expect(dialog).toHaveTextContent(scopeName ?? /global/i);
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await user.click(button);
  await user.click(screen.getByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/access-control/users/u-1/roles/assignment-2'));
  expect(remove).toHaveBeenCalledTimes(1);
});

it.each(['West', 'Global (all environments)'])('requires explicit scope and preserves assignment inputs on failure (%s)', async (scope) => {
  const user = userEvent.setup();
  const post = vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Save failed')).mockResolvedValue({});
  renderUsers();
  await user.click(await screen.findByText('operator'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Manage roles for operator');
  await user.click(screen.getByRole('combobox', { name: 'Role' }));
  await user.click(await screen.findByRole('option', { name: 'Operator' }));
  expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  await user.click(screen.getByRole('combobox', { name: 'Assignment scope' }));
  await user.click(await screen.findByRole('option', { name: scope }));
  const submit = screen.getByRole('button', { name: /^Assign/ });
  async function assign() {
    if (scope !== 'West') {
      expect(submit).toBeDisabled();
      await user.click(screen.getByRole('checkbox', { name: 'Assign the Operator role to operator across all environments' }));
    }
    await user.click(submit);
  }
  await assign();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not assign this role to operator');
  await assign();
  expect(post).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenLastCalledWith('/access-control/users/u-1/roles', {
    roleId: 'r-1', environmentId: scope === 'West' ? 'env-1' : undefined,
  });
});

it('locks role changes and keeps the dialog open until the grant finishes', async () => {
  const post = vi.spyOn(apiClient, 'post').mockReturnValue(new Promise(() => {}));
  const user = userEvent.setup();
  renderUsers();
  await user.click(await screen.findByText('operator'));
  await user.click(await screen.findByRole('combobox', { name: 'Role' }));
  await user.click(await screen.findByRole('option', { name: 'Operator' }));
  await user.click(screen.getByRole('combobox', { name: 'Assignment scope' }));
  await user.click(await screen.findByRole('option', { name: 'West' }));
  await user.dblClick(screen.getByRole('button', { name: 'Assign' }));
  expect(post).toHaveBeenCalledOnce();
  expect(screen.getByRole('combobox', { name: 'Assignment scope' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Revoke Viewer from operator globally' })).toBeDisabled();
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeVisible();
});

it('finds and assigns a scope beyond the first environment page', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});
  const user = userEvent.setup();
  renderUsers(null, true);
  await user.click(await screen.findByText('operator'));
  await user.click(await screen.findByRole('combobox', { name: 'Role' }));
  await user.click(await screen.findByRole('option', { name: 'Operator' }));
  await user.type(screen.getByRole('combobox', { name: 'Assignment scope' }), 'South');
  await user.click(await screen.findByRole('option', { name: 'South' }));
  const submit = screen.getByRole('button', { name: 'Assign' });
  await waitFor(() => expect(submit).toBeEnabled());
  await user.click(submit);
  expect(post).toHaveBeenCalledWith('/access-control/users/u-1/roles', { roleId: 'r-1', environmentId: 'env-101' });
});

it('returns keyboard focus to Roles on dismissal and tabs to secondary actions', async () => {
  const user = userEvent.setup();
  renderUsers();
  const roles = await screen.findByRole('button', { name: 'Manage roles for operator' });
  expect(roles).toHaveTextContent('Roles');
  roles.focus();
  await user.keyboard('{Enter}');
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(roles).toHaveFocus());
  await user.tab();
  expect(screen.getByRole('button', { name: 'More actions for operator' })).toHaveFocus();
});

it('requires confirmation to deactivate the selected user', async () => {
  const user = userEvent.setup();
  const remove = renderUsers();
  const row = await screen.findByRole('row', { name: /operator/ });
  const button = within(row).getByRole('button', { name: 'More actions for operator' });
  await user.click(button);
  await user.click(await screen.findByRole('menuitem', { name: 'Deactivate operator' }));
  expect(remove).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('operator');
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await waitFor(() => expect(button).toHaveFocus());
  await user.click(button);
  await user.click(await screen.findByRole('menuitem', { name: 'Deactivate operator' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Deactivate' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/access-control/users/u-1'));
  expect(remove).toHaveBeenCalledTimes(1);
});
