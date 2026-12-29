import { fireEvent, screen } from '@testing-library/react';
import { AppProviders } from '../../AppProviders';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';

afterEach(() => {
  vi.restoreAllMocks();
});

it('keeps protected navigation hidden while checking the current user', async () => {
  const get = vi.spyOn(apiClient, 'get').mockImplementation(url =>
    url === '/auth/me' ? new Promise(() => {}) : Promise.resolve({ data: {} }),
  );
  renderWithProviders(<AppProviders />, { route: '/dashboard' });

  await vi.dynamicImportSettled();
  expect(get).toHaveBeenCalledWith('/auth/me');
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(2);
});

it.each([
  ['credentials', '/login'],
  ['OIDC', '/login'],
  ['credentials', '/login/'],
  ['OIDC', '/LOGIN'],
  ['credentials', '/Login//?from=dashboard'],
])('keeps %s sign-in at %s public until submission', async (intent, route) => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { oidcEnabled: true } });
  renderWithProviders(<AppProviders />, { route });
  const oidc = await screen.findByRole('button', { name: /openid connect/i });
  await vi.dynamicImportSettled();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

  if (intent === 'credentials') fireEvent.input(screen.getByLabelText(/username/i), { target: { value: 'operator' } });
  else fireEvent.focus(oidc);
  await vi.dynamicImportSettled();

  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(get.mock.calls).toEqual([['/auth/config']]);
});
