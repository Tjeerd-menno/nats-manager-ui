import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { LiveMessageViewer } from './LiveMessageViewer';
import type { NatsLiveMessage } from '../types';

const mockSubscribe = vi.fn();
const mockUnsubscribe = vi.fn();
const mockPause = vi.fn();
const mockResume = vi.fn();
const mockClear = vi.fn();
const mockSetCap = vi.fn();

const defaultState = {
  messages: [] as NatsLiveMessage[],
  isConnected: false,
  subscriptionStatus: 'idle' as const,
  activeSubject: null as string | null,
  isPaused: false,
  pendingCount: 0,
  cap: 100,
  setCap: mockSetCap,
  subscribe: mockSubscribe,
  unsubscribe: mockUnsubscribe,
  pause: mockPause,
  resume: mockResume,
  clear: mockClear,
};

function toBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

vi.mock('../hooks/useCoreNats', () => ({
  useLiveMessages: vi.fn(() => defaultState),
}));

import { useLiveMessages } from '../hooks/useCoreNats';
const mockUseLiveMessages = vi.mocked(useLiveMessages);

beforeEach(() => {
  vi.clearAllMocks();
  mockUseLiveMessages.mockReturnValue({ ...defaultState });
});

it('renders subscribe button and subject input', () => {
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  expect(screen.getByRole('button', { name: /subscribe/i })).toBeInTheDocument();
  expect(screen.getByLabelText(/subject pattern/i)).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Not subscribed');
  expect(screen.getByText('Enter a subject pattern, then select Subscribe.')).toBeVisible();
});

it('subscribe button triggers subscribe with subject', async () => {
  const user = userEvent.setup();
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  const input = screen.getByLabelText(/subject pattern/i);
  await user.type(input, 'test.>');
  expect(screen.getByRole('status')).toHaveTextContent('Not subscribed');
  expect(screen.getByText('Select Subscribe to receive messages.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /subscribe/i }));

  expect(mockSubscribe).toHaveBeenCalledWith('test.>');
});

it('offers a new subject and retry when the subscription has closed', async () => {
  const user = userEvent.setup();
  mockUseLiveMessages.mockReturnValue({ ...defaultState, subscriptionStatus: 'closed' });
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  expect(screen.getByRole('status')).toHaveTextContent('Subscription closed');
  expect(screen.queryByText('Waiting for messages…')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Subject pattern'), 'orders');
  await user.click(screen.getByRole('button', { name: 'Retry subscription' }));
  expect(mockSubscribe).toHaveBeenCalledWith('orders');
});

it('shows unsubscribe button when connected', () => {
  mockUseLiveMessages.mockReturnValue({
    ...defaultState,
    isConnected: true,
    subscriptionStatus: 'connected',
    activeSubject: 'orders.>',
  });
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  expect(screen.getByRole('button', { name: /unsubscribe/i })).toBeInTheDocument();
  expect(screen.getByText('Waiting for messages…')).toBeVisible();
});

it.each([
  ['connecting', 'Subscribing', 'Waiting for the subscription to start…'],
  ['reconnecting', 'Reconnecting', 'Waiting for the connection to return…'],
] as const)('shows %s feedback before messages arrive', (subscriptionStatus, label, guidance) => {
  mockUseLiveMessages.mockReturnValue({
    ...defaultState,
    subscriptionStatus,
    activeSubject: 'orders.>',
  });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  expect(screen.getByRole('status')).toHaveTextContent(label);
  expect(screen.getByText(guidance)).toBeVisible();
  expect(screen.getByLabelText(/subject pattern/i)).toHaveValue('orders.>');
});

it('shows compact message metadata and opens details from the keyboard', async () => {
  const user = userEvent.setup();
  const msg: NatsLiveMessage = {
    subject: 'orders.created',
    receivedAt: new Date().toISOString(),
    payloadBase64: btoa('{"id":"1"}'),
    payloadSize: 9,
    headers: { Region: 'eu' },
    isBinary: false,
  };
  mockUseLiveMessages.mockReturnValue({ ...defaultState, isConnected: true, messages: [msg] });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  expect(screen.getByText('orders.created')).toBeVisible();
  expect(screen.getByText(/9 B · 1 header/)).toHaveTextContent(new Date(msg.receivedAt).toLocaleTimeString());
  const toggle = screen.getByRole('button', { name: 'Toggle message for orders.created' });
  toggle.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByText('eu')).toBeVisible();
  await user.keyboard(' ');
  expect(screen.queryByText('eu')).not.toBeInTheDocument();
});

it('masks sensitive fields before slicing the live preview, including escaped quotes', async () => {
  const payload = JSON.stringify({ id: 17, password: 'prefix"visible-tail'.repeat(60), text: 'a'.repeat(90) });
  const msg: NatsLiveMessage = {
    subject: 'orders.preview',
    receivedAt: new Date().toISOString(),
    payloadBase64: toBase64(payload),
    payloadSize: payload.length,
    headers: {},
    isBinary: false,
  };
  mockUseLiveMessages.mockReturnValue({ ...defaultState, messages: [msg] });

  const { container } = renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  expect(screen.getByText(/REDACTED/)).toHaveTextContent(/"id":17.*REDACTED.*…/);
  expect(container).not.toHaveTextContent(/prefix|visible-tail/);
  await userEvent.setup().click(screen.getByText('orders.preview'));
  expect(screen.getAllByText(/REDACTED/)).toHaveLength(2);
  expect(container).not.toHaveTextContent(/prefix|visible-tail/);
});

it('decodes only a short prefix of a large message until expanded', async () => {
  const payload = JSON.stringify({ id: 8, token: 'example', body: 'x'.repeat(10_000) });
  const msg: NatsLiveMessage = {
    subject: 'orders.large', receivedAt: new Date().toISOString(),
    payloadBase64: btoa(payload), payloadSize: payload.length, headers: {}, isBinary: false,
  };
  mockUseLiveMessages.mockReturnValue({ ...defaultState, messages: [msg] });
  const decode = vi.spyOn(globalThis, 'atob');
  try {
    renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
    expect(screen.getByText(/REDACTED/)).toHaveTextContent(/"id":8.*REDACTED.*…/);
    expect(decode).toHaveBeenCalledWith(msg.payloadBase64.slice(0, 512));
    expect(decode).not.toHaveBeenCalledWith(msg.payloadBase64);
    await userEvent.setup().click(screen.getByText('orders.large'));
    expect(decode).toHaveBeenCalledWith(msg.payloadBase64);
  } finally {
    decode.mockRestore();
  }
});

it('renders UTF-8 payload preview decoded from Base64', () => {
  const msg: NatsLiveMessage = {
    subject: 'orders.utf8',
    receivedAt: new Date().toISOString(),
    payloadBase64: toBase64('Hello 👋'),
    payloadSize: 10,
    headers: {},
    isBinary: false,
  };
  mockUseLiveMessages.mockReturnValue({ ...defaultState, isConnected: true, messages: [msg] });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  expect(screen.getByText('Hello 👋')).toBeInTheDocument();
});

it('renders binary payload preview as labelled hex', async () => {
  const user = userEvent.setup();
  const msg: NatsLiveMessage = {
    subject: 'orders.binary',
    receivedAt: new Date().toISOString(),
    payloadBase64: btoa(String.fromCharCode(0, 255, 16)),
    payloadSize: 3,
    headers: {},
    isBinary: true,
  };
  mockUseLiveMessages.mockReturnValue({ ...defaultState, isConnected: true, messages: [msg] });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  expect(screen.getByText(/binary payload \(3 bytes, hex\): 00 ff 10/i)).toBeInTheDocument();
  await user.click(screen.getByText('orders.binary'));
  expect(screen.getByText(/binary payload rendered as hex bytes/i)).toBeInTheDocument();
});

it('keeps the message cap editable and provides touch steppers', async () => {
  const original = window.matchMedia;
  const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    ...original(query), matches: query === '(pointer: coarse)',
  }));
  mockUseLiveMessages.mockReturnValue({ ...defaultState, cap: 250 });
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  match.mockRestore();

  const user = userEvent.setup();
  expect(screen.getByLabelText('Message cap')).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Increase message cap' }));
  expect(mockSetCap).toHaveBeenLastCalledWith(300);
  await user.click(screen.getByRole('button', { name: 'Decrease message cap' }));
  expect(mockSetCap).toHaveBeenLastCalledWith(200);
});

it('pause button calls pause when connected', async () => {
  const user = userEvent.setup();
  mockUseLiveMessages.mockReturnValue({ ...defaultState, isConnected: true });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  await user.click(screen.getByRole('button', { name: /pause/i }));
  expect(mockPause).toHaveBeenCalled();
});

it('resume button calls resume when paused', async () => {
  const user = userEvent.setup();
  mockUseLiveMessages.mockReturnValue({
    ...defaultState,
    isConnected: true,
    subscriptionStatus: 'connected',
    activeSubject: 'orders.>',
    isPaused: true,
    pendingCount: 5,
  });

  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  expect(screen.getByText('Select Resume to show incoming messages.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /resume/i }));
  expect(mockResume).toHaveBeenCalled();
});

it('clear button empties the list', async () => {
  const user = userEvent.setup();
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  await user.click(screen.getByRole('button', { name: /clear messages/i }));
  expect(mockClear).toHaveBeenCalled();
});

it('shows one linked correction and restores idle guidance once the pattern is valid', async () => {
  const user = userEvent.setup();
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);

  const input = screen.getByLabelText(/subject pattern/i);
  await user.type(input, 'orders with spaces');

  expect(input).toHaveAccessibleDescription(/spaces.*orders\.created/i);
  await user.click(screen.getByRole('button', { name: 'Subscribe' }));
  expect(input).toHaveFocus();
  expect(screen.getAllByText(/spaces/i)).toHaveLength(1);
  expect(screen.queryByText(/select Subscribe/i)).not.toBeInTheDocument();
  expect(mockSubscribe).not.toHaveBeenCalled();

  await user.clear(input);
  await user.type(input, 'orders.created');
  expect(input).not.toBeInvalid();
  expect(screen.getByText('Select Subscribe to receive messages.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Subscribe' }));
  expect(mockSubscribe).toHaveBeenCalledWith('orders.created');
});

it('focuses a missing subject without showing competing guidance', async () => {
  renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Subscribe' }));
  const input = screen.getByLabelText('Subject pattern');
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription(/enter a subject.*orders\.created/i);
  expect(screen.queryByText(/select Subscribe/i)).not.toBeInTheDocument();
  expect(mockSubscribe).not.toHaveBeenCalled();
});
