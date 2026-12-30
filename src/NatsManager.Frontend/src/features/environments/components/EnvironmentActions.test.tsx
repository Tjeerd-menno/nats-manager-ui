import { notifications } from '@mantine/notifications';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { EnvironmentList } from './EnvironmentList';

afterEach(() => vi.restoreAllMocks());

it('waits for the completed search and cancels superseded reads', async () => {
  const get = vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: { items: [{ id: 'env-1', name: 'Production', connectionStatus: 'Available' }] }, headers: {} })
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue({ data: { items: [] }, headers: {} });
  renderWithProviders(<EnvironmentList onCreate={vi.fn()} onEdit={vi.fn()} onSelect={vi.fn()} />);
  await screen.findByText('Production');
  const input = screen.getByRole('textbox', { name: 'Search environments' });
  for (const value of ['m', 'mi', 'missing']) fireEvent.change(input, { target: { value } });
  expect(screen.queryByText('Production')).not.toBeInTheDocument();
  expect(get).toHaveBeenCalledOnce();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(get.mock.calls[1]?.[1]?.params).toMatchObject({ search: 'missing', page: 1 });
  fireEvent.change(input, { target: { value: 'another' } });
  expect(await screen.findByText('No environments match this search.')).toBeVisible();
  expect(get.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
});

it.each([
  ['Disable', 'disable'], ['Enable', 'enable'], ['Test Connection', 'test the connection to'], ['Delete', 'delete'],
])('names the environment and explains denied %s actions', async (label, action) => {
  const user = userEvent.setup();
  const environment = { id: 'env-1', name: 'Production', isEnabled: label !== 'Enable', connectionStatus: 'Available' };
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [environment] }, headers: {} });
  const denied = { isAxiosError: true, response: { status: 403 } };
  vi.spyOn(apiClient, 'post').mockRejectedValue(denied);
  vi.spyOn(apiClient, 'delete').mockRejectedValue(denied);
  const notify = vi.spyOn(notifications, 'show').mockReturnValue('test');
  renderWithProviders(
    <ModalsProvider>
      <EnvironmentList onCreate={vi.fn()} onEdit={vi.fn()} onSelect={vi.fn()} />
    </ModalsProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Actions for Production' }));
  await user.click(await screen.findByRole('menuitem', { name: label }));
  if (label === 'Delete') await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Could not ' + action + ' Production.', message: expect.stringMatching(/operator access/),
  })));
});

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
