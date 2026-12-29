import { ModalsProvider } from '@mantine/modals';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import UsersPage from './UsersPage';

afterEach(() => vi.restoreAllMocks());

function renderUsers(environmentId: string | null = null) {
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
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

it.each([null, 'env-123456789'])('confirms user, role and scope before revoking access (%s)', async (scope) => {
  const user = userEvent.setup();
  const remove = renderUsers(scope);
  await user.click(await screen.findByText('operator'));
  const row = await screen.findByRole('row', { name: /Viewer/ });
  const button = within(row).getByRole('button');
  await user.click(button);
  expect(remove).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog', { name: /revoke/i });
  expect(dialog).toHaveTextContent('operator');
  expect(dialog).toHaveTextContent('Viewer');
  expect(dialog).toHaveTextContent(scope ?? /global/i);
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await user.click(button);
  await user.click(screen.getByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/access-control/users/u-1/roles/assignment-2'));
  expect(remove).toHaveBeenCalledTimes(1);
});

it('requires confirmation to deactivate the selected user', async () => {
  const user = userEvent.setup();
  const remove = renderUsers();
  const row = await screen.findByRole('row', { name: /operator/ });
  const button = within(row).getByRole('button', { name: 'Deactivate operator' });
  await user.click(button);
  expect(remove).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('operator');
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await user.click(button);
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Deactivate' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/access-control/users/u-1'));
  expect(remove).toHaveBeenCalledTimes(1);
});
