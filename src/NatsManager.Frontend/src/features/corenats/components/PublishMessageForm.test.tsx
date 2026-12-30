import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { PublishMessageForm } from './PublishMessageForm';

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'Europe West (PROD)' }));

const mockMutate = vi.fn();

vi.mock('../hooks/useCoreNats', () => ({
  usePublishMessage: vi.fn(() => ({
    mutate: mockMutate,
    isPending: false,
    error: null,
    isSuccess: false,
  })),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockMutate.mockReset();
});

it('submit button is disabled when subject is empty', () => {
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);
  const button = screen.getByRole('button', { name: /publish/i });
  expect(button).toBeDisabled();
});

it('enforces the encoded size for UTF-8 and decoded hex bytes', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="west" maxPayload={2} />);
  await user.type(screen.getByLabelText(/subject/i), 'orders');
  const payload = screen.getByRole('textbox', { name: 'Payload' });
  const send = screen.getByRole('button', { name: /publish/i });
  await user.type(payload, '\u00e9');
  expect(screen.getByText('2 of 2 bytes')).toBeVisible();
  expect(send).toBeEnabled();
  await user.type(payload, 'x');
  expect(send).toBeDisabled();
  await user.clear(payload);
  await user.click(screen.getByRole('radio', { name: /hex bytes/i }));
  await user.type(payload, 'ffee');
  expect(send).toBeEnabled();
  await user.type(payload, '00');
  expect(send).toBeDisabled();
});

it('JSON format with invalid JSON disables submit', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  const subjectInput = screen.getByLabelText(/subject/i);
  await user.type(subjectInput, 'test.subject');

  expect(screen.getByRole('button', { name: 'Publish live message' }))
    .toHaveAccessibleDescription(/test.subject in Europe West \(PROD\).*Subscribers.*change data/);
  expect(screen.getByRole('radiogroup', { name: 'Payload Format' })).toBeVisible();
  const jsonButton = screen.getByRole('radio', { name: /json/i });
  await user.click(jsonButton);

  const payloadInput = screen.getByRole('textbox', { name: 'Payload' });
  await user.type(payloadInput, 'not-json');

  await waitFor(() => {
    expect(screen.getByText(/not valid json/i)).toBeInTheDocument();
  });

  const button = screen.getByRole('button', { name: /publish/i });
  expect(button).toBeDisabled();
});

it('subject with whitespace disables submit', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  await user.type(screen.getByLabelText(/subject/i), 'orders with spaces');

  expect(await screen.findByText('Subject must not contain whitespace')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /publish/i })).toBeDisabled();
});

it('Hex Bytes format with invalid hex disables submit', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  await user.type(screen.getByLabelText(/subject/i), 'test.subject');
  await user.click(screen.getByRole('radio', { name: /hex bytes/i }));
  await user.type(screen.getByRole('textbox', { name: 'Payload' }), 'not-hex');

  expect(await screen.findByText(/not valid hex bytes/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /publish/i })).toBeDisabled();
});

it('shows success notification after mutation success', async () => {
  const user = userEvent.setup();
  mockMutate.mockImplementation((_req: unknown, options: { onSuccess?: () => void }) => {
    options.onSuccess?.();
  });

  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  const subjectInput = screen.getByLabelText(/subject/i);
  await user.type(subjectInput, 'test.subject');

  const button = screen.getByRole('button', { name: /publish/i });
  await user.click(button);

  await waitFor(() => {
    expect(screen.getByText('Message published successfully.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss success message' })).toBeVisible();
  });
});

it('shows error notification after mutation failure with fields preserved', async () => {
  const user = userEvent.setup();
  mockMutate.mockImplementation((_req: unknown, options: { onError?: (e: Error) => void }) => {
    options.onError?.(new Error('Network failure'));
  });

  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  const subjectInput = screen.getByLabelText(/subject/i);
  await user.type(subjectInput, 'test.subject');

  const button = screen.getByRole('button', { name: /publish/i });
  await user.click(button);

  await waitFor(() => {
    expect(screen.getByText(/publish failed/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss error message' })).toBeVisible();
  });

  expect(subjectInput).toHaveValue('test.subject');
});

it('blocks incomplete headers immediately and shows errors after interaction', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  const subjectInput = screen.getByLabelText(/subject/i);
  await user.type(subjectInput, 'test.subject');

  const addButton = screen.getByRole('button', { name: /add header/i });
  await user.click(addButton);

  await user.click(addButton);
  const button = screen.getByRole('button', { name: /publish/i });
  expect(button).toBeDisabled();
  expect(screen.queryByText('Key required')).not.toBeInTheDocument();
  await user.click(screen.getByRole('textbox', { name: 'Header 1 key' }));
  await user.tab();
  expect(screen.getByRole('textbox', { name: 'Header 1 value' })).toHaveFocus();
  expect(screen.getByText('Key required')).toBeVisible();

  await user.type(screen.getByRole('textbox', { name: 'Header 2 key' }), 'X-Test');
  await user.type(screen.getByRole('textbox', { name: 'Header 2 value' }), 'test');
  expect(screen.getByRole('button', { name: 'Remove header 2' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Remove header 1' }));
  expect(screen.getByRole('textbox', { name: 'Header 1 key' })).toHaveValue('X-Test');
  expect(screen.getByRole('textbox', { name: 'Header 1 value' })).toHaveValue('test');
  expect(button).toBeEnabled();
});

it('whitespace-only header key shows validation error', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  await user.type(screen.getByLabelText(/subject/i), 'test.subject');
  await user.click(screen.getByRole('button', { name: /add header/i }));
  await user.type(screen.getByPlaceholderText(/key/i), '   ');

  expect(screen.getByText(/key required/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /publish/i })).toBeDisabled();
});

it('duplicate header keys show validation errors', async () => {
  const user = userEvent.setup();
  renderWithProviders(<PublishMessageForm environmentId="env-1" />);

  await user.type(screen.getByLabelText(/subject/i), 'test.subject');
  await user.click(screen.getByRole('button', { name: /add header/i }));
  await user.click(screen.getByRole('button', { name: /add header/i }));

  const keyInputs = screen.getAllByPlaceholderText(/key/i);
  await user.type(keyInputs[0]!, 'X-Test');
  await user.type(keyInputs[1]!, ' x-test ');

  expect(screen.getAllByText(/duplicate key/i)).toHaveLength(2);
  expect(screen.getByRole('button', { name: /publish/i })).toBeDisabled();
});
