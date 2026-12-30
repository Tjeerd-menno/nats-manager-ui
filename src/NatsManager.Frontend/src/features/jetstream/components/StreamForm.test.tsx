import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { StreamForm } from './StreamForm';
import { useCreateStream } from '../hooks/useJetStream';

vi.mock('../hooks/useJetStream', () => ({
  useCreateStream: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useUpdateStream: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'West (Production)' }));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

describe('StreamForm', () => {
  const defaultProps = {
    opened: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders create stream form', () => {
    renderWithProviders(<StreamForm {...defaultProps} />);
    expect(screen.getByText('Create Stream')).toBeInTheDocument();
  });

  it('renders edit stream form when existingConfig provided', () => {
    const config = {
      name: 'orders',
      description: 'Order events',
      subjects: ['orders.>'],
      retentionPolicy: 'Limits',
      maxMessages: -1,
      maxBytes: -1,
      maxAge: 0,
      storageType: 'File',
      replicas: 1,
      discardPolicy: 'Old',
      maxMsgSize: -1,
      denyDelete: false,
      denyPurge: false,
      allowRollup: false,
    };

    renderWithProviders(<StreamForm {...defaultProps} existingConfig={config} />);
    expect(screen.getByText('Update Stream')).toBeInTheDocument();
  });

  it('summarizes collapsed limits and reveals a hidden invalid limit on submit', async () => {
    const user = userEvent.setup();
    renderWithProviders(<StreamForm {...defaultProps} />);
    const section = screen.getByText('Limits and replicas');
    const bytes = screen.getByLabelText('Max Bytes');
    expect(bytes).not.toBeVisible();
    expect(screen.getByText('Unlimited messages · unlimited bytes · 1 replica')).toBeVisible();
    await user.type(screen.getByPlaceholderText('my-stream'), 'orders');
    await user.type(screen.getByPlaceholderText('Type a subject and press Enter'), 'orders.>{Enter}');
    await user.click(section);
    await user.clear(bytes);
    await user.type(bytes, '0');
    await user.click(section);
    expect(bytes).not.toBeVisible();
    expect(screen.getByText(/0 bytes/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Max Bytes must be -1 or at least 1')).toBeVisible();
    expect(bytes).toHaveFocus();
  });

  it('steps touch limits across unlimited and respects replica bounds without submitting', async () => {
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(pointer: coarse)',
    }));
    renderWithProviders(<StreamForm {...defaultProps} />);
    match.mockRestore();

    const user = userEvent.setup();
    await user.click(screen.getByText('Limits and replicas'));
    const button = (name: string) => screen.getByRole('button', { name });
    for (const label of ['Max Messages', 'Max Bytes']) {
      const input = screen.getByLabelText(label);
      expect(button('Decrease ' + label)).toBeDisabled();
      await user.click(button('Increase ' + label));
      expect(input).toHaveValue('1');
      await user.click(button('Decrease ' + label));
      expect(input).toHaveValue('-1');
    }
    const replicas = screen.getByLabelText('Replicas');
    expect(button('Decrease Replicas')).toBeDisabled();
    await user.clear(replicas);
    await user.type(replicas, '4');
    await user.click(button('Increase Replicas'));
    expect(replicas).toHaveValue('5');
    expect(button('Increase Replicas')).toBeDisabled();
    await user.click(button('Decrease Replicas'));
    expect(replicas).toHaveValue('4');
    expect(screen.queryByText('Stream name is required')).not.toBeInTheDocument();
  });

  it('does not render when closed', () => {
    renderWithProviders(<StreamForm {...defaultProps} opened={false} />);
    expect(screen.queryByText('Create Stream')).not.toBeInTheDocument();
  });

  it('centers the first invalid field on empty submission and shows its inline error', async () => {
    const user = userEvent.setup();
    renderWithProviders(<StreamForm {...defaultProps} />);
    const name = screen.getByPlaceholderText('my-stream');
    name.scrollIntoView = vi.fn();
    expect(name).toBeRequired();
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Stream name is required')).toBeVisible();
    expect(name).toHaveFocus();
    expect(name.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  });

  it('reveals the required Subjects field when a name is submitted alone', async () => {
    const user = userEvent.setup();
    renderWithProviders(<StreamForm {...defaultProps} />);
    const subjects = screen.getByPlaceholderText('Type a subject and press Enter');
    subjects.scrollIntoView = vi.fn();
    expect(subjects).toBeRequired();
    await user.type(screen.getByPlaceholderText('my-stream'), 'orders');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('At least one subject is required')).toBeVisible();
    expect(subjects).toHaveFocus();
    expect(subjects.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  });

  it('rejects dots in a stream name and preserves a dotted subject on correction', async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    vi.mocked(useCreateStream).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<typeof useCreateStream>);
    renderWithProviders(<StreamForm {...defaultProps} />);

    const name = screen.getByRole('textbox', { name: 'Name' });
    const create = screen.getByRole('button', { name: 'Create' });
    await user.type(name, 'orders.eu');
    await user.type(screen.getByPlaceholderText('Type a subject and press Enter'), 'orders.eu{Enter}');
    await user.click(create);
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/Replace dots with hyphens or underscores/);
    expect(mutate).not.toHaveBeenCalled();

    await user.clear(name);
    await user.type(name, 'orders-eu_1');
    await user.click(create);
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'orders-eu_1', subjects: ['orders.eu'] }),
      expect.anything(),
    );
  });

  it('validates stream name and subject input before submitting', async () => {
    const user = userEvent.setup();
    const createStream = vi.fn();
    vi.mocked(useCreateStream).mockReturnValue({
      mutate: createStream,
      isPending: false,
    } as unknown as ReturnType<typeof useCreateStream>);

    renderWithProviders(<StreamForm {...defaultProps} />);

    await user.type(screen.getByPlaceholderText('my-stream'), 'orders#bad');
    await user.type(screen.getByPlaceholderText('Type a subject and press Enter'), 'orders with spaces{Enter}');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Use letters, numbers, hyphens, or underscores in the stream name.')).toBeInTheDocument();
    expect(await screen.findByText('Subject must not contain whitespace')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('my-stream')).toHaveFocus();
    expect(createStream).not.toHaveBeenCalled();
  });
});
