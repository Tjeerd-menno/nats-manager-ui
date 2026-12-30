import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { KvKeyEditor } from './KvKeyEditor';
import { usePutKvKey } from '../hooks/useKv';

vi.mock('../hooks/useKv', () => ({
  usePutKvKey: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'West (Production)' }));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

// Mantine Textarea Autosize has a jsdom limitation with ref.addEventListener.
// Mock @mantine/core Textarea with a plain textarea to avoid this.
vi.mock('@mantine/core', async () => {
  const actual = await vi.importActual<typeof import('@mantine/core')>('@mantine/core');
  return {
    ...actual,
    Textarea: (props: Record<string, unknown>) => {
      const { label, ...rest } = props;
      return (
        <div>
          {label ? <label>{String(label)}</label> : null}
          <textarea aria-label={String(label ?? '')} {...rest} />
        </div>
      );
    },
  };
});

describe('KvKeyEditor', () => {
  const defaultProps = {
    opened: true,
    onClose: vi.fn(),
    bucketName: 'config',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders key editor form when opened', () => {
    renderWithProviders(<KvKeyEditor {...defaultProps} />);
    expect(screen.getByText('Key')).toBeInTheDocument();
    expect(screen.getByText('Value')).toBeInTheDocument();
  });

  it('does not render when closed', () => {
    renderWithProviders(<KvKeyEditor {...defaultProps} opened={false} />);
    expect(screen.queryByText('Key')).not.toBeInTheDocument();
  });

  it('validates key input before submitting', async () => {
    const user = userEvent.setup();
    const putKey = vi.fn();
    vi.mocked(usePutKvKey).mockReturnValue({
      mutate: putKey,
      isPending: false,
    } as unknown as ReturnType<typeof usePutKvKey>);

    renderWithProviders(<KvKeyEditor {...defaultProps} />);
    const keyInput = screen.getAllByRole('textbox')[0]!;

    // Whitespace-only key trims to empty and should be rejected
    await user.type(keyInput, '   ');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Key is required')).toBeInTheDocument();
    expect(putKey).not.toHaveBeenCalled();

    // Keys with special characters like ../secret are valid KV keys
    await user.clear(keyInput);
    await user.type(keyInput, '../secret');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(putKey).toHaveBeenCalledWith(expect.objectContaining({ key: '../secret' }), expect.anything());
  });
});
