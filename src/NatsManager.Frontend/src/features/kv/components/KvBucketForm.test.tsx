import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { KvBucketForm } from './KvBucketForm';

vi.mock('../../../shared/useEnvironmentLabel', () => ({
  useEnvironmentLabel: (id: string) => id === 'west' ? 'Europe West (Production)' : id,
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId: 'west' }),
}));

afterEach(() => vi.restoreAllMocks());

it('shows rejected bucket writes and leaves the name editable', async () => {
  vi.spyOn(apiClient, 'post').mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
  const user = userEvent.setup();
  renderWithProviders(<KvBucketForm opened onClose={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Create' })).toHaveAccessibleDescription('Europe West (Production)');
  const name = screen.getByRole('textbox', { name: 'Bucket Name' });
  await user.type(name, 'config');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not create KV bucket');
  expect(name).toHaveValue('config');
});
