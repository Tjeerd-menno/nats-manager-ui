import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Table } from '@mantine/core';
import { renderWithProviders } from '../test-utils';
import { ActionRow } from './ActionRow';

function setup() {
  const activate = vi.fn();
  const remove = vi.fn();
  renderWithProviders(
    <Table>
      <Table.Tbody>
        <ActionRow label="Open orders" onActivate={activate}>
          <Table.Td>orders</Table.Td>
          <Table.Td><button onClick={remove}>Remove</button></Table.Td>
        </ActionRow>
      </Table.Tbody>
    </Table>,
  );
  return { activate, remove, cell: screen.getByText('orders'), user: userEvent.setup() };
}

it('activates from a cell or the keyboard and leaves nested controls independent', async () => {
  const { activate, remove, cell, user } = setup();
  await user.click(cell);
  expect(activate).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Remove' }));
  expect(remove).toHaveBeenCalledOnce();
  expect(activate).toHaveBeenCalledTimes(1);
  await user.tab();
  expect(screen.getByRole('button', { name: 'Open orders' })).toHaveFocus();
  await user.keyboard('{Enter} ');
  expect(activate).toHaveBeenCalledTimes(3);
});

it('ignores a drag and clicks on selected text', async () => {
  const { activate, cell, user } = setup();
  await user.pointer([
    { target: cell, keys: '[MouseLeft>]', coords: { x: 10, y: 10 } },
    { target: cell, coords: { x: 80, y: 10 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(activate).not.toHaveBeenCalled();
  const selection = window.getSelection()!;
  selection.selectAllChildren(cell);
  try {
    fireEvent.click(cell, { clientX: 10, clientY: 10 });
    expect(activate).not.toHaveBeenCalled();
  } finally {
    selection.removeAllRanges();
  }
});
