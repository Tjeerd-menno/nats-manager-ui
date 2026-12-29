import { ModalsProvider } from '@mantine/modals';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { EnvironmentList } from './EnvironmentList';

afterEach(() => vi.restoreAllMocks());

it('deletes only the named environment after confirmation', async () => {
  const user = userEvent.setup();
  const environment = { id: 'env-1', name: 'Production', isProduction: true, isEnabled: true, connectionStatus: 'Available' };
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [environment] }, headers: {} });
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({});
  const select = vi.fn();
  renderWithProviders(
    <ModalsProvider>
      <EnvironmentList onCreate={vi.fn()} onEdit={vi.fn()} onSelect={select} />
    </ModalsProvider>,
  );

  const row = await screen.findByRole('row', { name: /Production/ });
  const openDialog = async () => {
    await user.click(within(row).getByRole('button', { name: 'Actions for Production' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(select).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    return within(await screen.findByRole('dialog'));
  };

  const dialog = await openDialog();
  expect(dialog.getByText(/Production/)).toHaveTextContent(/role assignments/i);
  await user.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await user.click((await openDialog()).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/environments/env-1'));
  expect(remove).toHaveBeenCalledTimes(1);
});
