import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Route, RouterProvider, Routes, useLocation } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { createQueryWrapper, renderWithProviders } from '../../test-utils';
import { EnvironmentContext } from '../environments/EnvironmentContext';
import ObjectStorePage from './ObjectStorePage';

import { useCanOperate } from '../../shared/useCanOperate';

vi.mock('../../shared/useCanOperate', () => ({ useCanOperate: vi.fn(() => true) }));
vi.mock('../../shared/useEnvironmentLabel', () => ({
  useEnvironmentLabel: (id: string) => id === 'env-1' ? 'Europe West (Production)' : 'Sandbox',
}));

vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

const buckets = '/environments/env-1/objectstore/buckets';
const objects = `${buckets}/assets/objects`;

function RelationshipTarget() {
  const { search } = useLocation();
  return <output>{new URLSearchParams(search).get('resourceId')}</output>;
}

function renderStore(route = '/objectstore/buckets/assets', name = 'report#2?x%23') {
  const item = { name, size: 12, chunks: 1 };
  vi.mocked(apiClient.get).mockImplementation(async (url) => {
    if (url === buckets) return { data: { items: [{ bucketName: 'assets', objectCount: 1, totalSize: 12 }] } };
    if (url === objects) return { data: { items: [item] } };
    return { data: item };
  });
  renderWithProviders(
    <EnvironmentContext.Provider value={{ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() }}>
      <ModalsProvider>
        <Routes>
          <Route path="/objectstore/buckets/:bucketName?/objects?/:objectName?" element={<ObjectStorePage />} />
          <Route path="/environments/:environmentId/relationships" element={<RelationshipTarget />} />
        </Routes>
      </ModalsProvider>
    </EnvironmentContext.Provider>,
    { route },
  );
}

beforeEach(() => vi.clearAllMocks());

it.each(['.', '..', 'folder/file'])('blocks deletion when %s cannot be addressed as one URL segment', async (name) => {
  renderStore(undefined, name);
  expect(await screen.findByRole('button', { name: `Delete object ${name}` })).toBeDisabled();
});

it('tabs to the bucket link before Delete and opens it with Enter', async () => {
  const user = userEvent.setup();
  renderStore('/objectstore/buckets');
  const open = await screen.findByRole('link', { name: 'assets' });
  expect(open).toHaveAttribute('href', '/objectstore/buckets/assets');
  screen.getByRole('button', { name: 'Create Bucket' }).focus();
  await user.tab();
  expect(open).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Delete bucket assets' })).toHaveFocus();
  await user.tab({ shift: true });
  await user.keyboard('{Enter}');
  expect(await screen.findByText('report#2?x%23')).toBeVisible();
});

it('opens a bucket from a non-interactive cell without duplicate controls', async () => {
  renderStore('/objectstore/buckets');
  const row = await screen.findByRole('row', { name: /assets/ });
  expect(within(row).getAllByRole('button')).toHaveLength(1);
  await userEvent.click(within(row).getByText('12 B'));
  expect(await screen.findByText('report#2?x%23')).toBeVisible();
});

it('shows object metadata without offering restricted actions to readers', async () => {
  vi.mocked(useCanOperate).mockReturnValueOnce(false);
  renderStore();
  expect(await screen.findByText('report#2?x%23')).toBeVisible();
  expect(screen.getByText(/operator access/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Upload|Open|Delete/ })).not.toBeInTheDocument();
});

it('does not fetch restricted object details when opening a deep link', () => {
  vi.mocked(useCanOperate).mockReturnValueOnce(false);
  renderStore('/objectstore/buckets/assets/objects/logo');
  expect(screen.getByText(/operator access/)).toBeVisible();
  expect(apiClient.get).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: /Download/ })).not.toBeInTheDocument();
});

it.each([
  ['/objectstore/buckets', 'Create Bucket', 'Bucket Name', 'Create'],
  ['/objectstore/buckets/assets', 'Upload Object', 'Object Name', 'Upload'],
])('retains the input when %s rejects a write', async (route, action, field, submit) => {
  const user = userEvent.setup();
  vi.mocked(apiClient.post).mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
  renderStore(route);
  await user.click(await screen.findByRole('button', { name: action }));
  const input = screen.getByRole('textbox', { name: field });
  await user.type(input, 'reports');
  const file = new File(['report'], 'report.txt');
  if (submit === 'Upload') await user.upload(screen.getByLabelText('Object file'), file);
  await user.click(screen.getByRole('button', { name: submit }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not');
  expect(input).toHaveValue('reports');
  if (submit === 'Upload') expect(screen.getByLabelText<HTMLInputElement>('Object file').files?.[0]).toBe(file);
});

it('uploads to the same escaped object path', async () => {
  const user = userEvent.setup();
  renderStore();
  await user.click(await screen.findByRole('button', { name: 'Upload Object' }));
  await user.type(screen.getByRole('textbox', { name: /object name/i }), 'report#2?x%23');
  await user.upload(screen.getByLabelText('Object file'), new File(['abc'], 'file.txt'));
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
    `${objects}/report%232%3Fx%2523/upload`, expect.anything(), expect.anything(),
  ));
});

it.each([
  ['/objectstore/buckets', 'assets', `${buckets}/assets`],
  ['/objectstore/buckets/assets', 'report#2?x%23', `${objects}/report%232%3Fx%2523`],
])('requires confirmation to delete from %s', async (route, target, path) => {
  const user = userEvent.setup();
  renderStore(route);
  const row = await screen.findByRole('row', { name: (name) => name.includes(target) });
  const button = within(row).getByRole('button', { name: /^Delete/ });
  await user.click(button);
  expect(apiClient.delete).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(target);
  expect(dialog).toHaveTextContent('assets');
  expect(dialog).toHaveTextContent('Europe West (Production)');
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(apiClient.delete).not.toHaveBeenCalled();
  await user.click(button);
  const reopened = within(await screen.findByRole('dialog'));
  expect(reopened.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await user.type(reopened.getByRole('textbox'), target);
  await user.click(reopened.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith(path, { headers: { 'X-Confirm': 'true' } }));
  expect(apiClient.delete).toHaveBeenCalledTimes(1);
});

function StoreAtLocation() {
  const { state } = useLocation();
  return (
    <EnvironmentContext.Provider value={{ selectedEnvironmentId: state.environmentId, selectEnvironment: vi.fn() }}>
      <ObjectStorePage />
    </EnvironmentContext.Provider>
  );
}

it.each([
  ['Delete object report', '/assets', '/backups', `${objects}/report`],
  ['Delete bucket assets', '', '', `${buckets}/assets`],
])('keeps the original target after Back while confirming "%s"', async (button, target, previous, path) => {
  const user = userEvent.setup();
  vi.mocked(apiClient.get).mockImplementation(async url => ({
    data: { items: url.endsWith('/objects')
      ? [{ name: 'report', size: 12, chunks: 1 }]
      : [{ bucketName: 'assets', objectCount: 1, totalSize: 12 }] },
  }));
  const router = createMemoryRouter(
    [{ path: '/objectstore/buckets/:bucketName?', element: <StoreAtLocation /> }],
    { initialEntries: [
      { pathname: `/objectstore/buckets${previous}`, state: { environmentId: 'env-2' } },
      { pathname: `/objectstore/buckets${target}`, state: { environmentId: 'env-1' } },
    ] },
  );
  const { wrapper, queryClient } = createQueryWrapper();
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity } });
  render(
    <MantineProvider env="test">
      <ModalsProvider><RouterProvider router={router} /></ModalsProvider>
    </MantineProvider>,
    { wrapper },
  );

  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Europe West (Production)');
  expect(dialog).toHaveTextContent('assets');
  await act(() => router.navigate(-1));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith(
    `/environments/env-2/objectstore/buckets${previous ? '/backups/objects' : ''}`,
  ));
  await user.type(within(dialog).getByRole('textbox'), target ? 'report' : 'assets');
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledExactlyOnceWith(path, { headers: { 'X-Confirm': 'true' } }));
  expect(apiClient.get).toHaveBeenCalledTimes(2);

  vi.mocked(apiClient.get).mockClear();
  await act(() => router.navigate(1));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith(target ? objects : buckets));
});

it('preserves literal %2F in object details, downloads and relationships', async () => {
  const user = userEvent.setup();
  const name = 'a%2Fb%2fc%252F#?';
  const path = `${objects}/a%252Fb%252fc%25252F%23%3F`;
  renderStore(undefined, name);
  await user.click(await screen.findByText(name));
  await screen.findByRole('heading', { name });
  expect(apiClient.get).toHaveBeenCalledWith(path);
  const link = screen.getByRole('link', { name: /download/i });
  expect(link).toHaveAttribute('href', `/api${path}/download`);
  expect(link).toHaveAttribute('download', name);
  await user.click(screen.getByRole('button', { name: 'View Relationships' }));
  expect(await screen.findByRole('status')).toHaveTextContent(`assets/${name}`);
});

it.each(['a%2Fb', 'a%zz'])('rejects invalid object segment %s without requesting another object', async (segment) => {
  renderStore(`/objectstore/buckets/assets/objects/${segment}`, segment);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load object');
  expect(apiClient.get).not.toHaveBeenCalled();
});

it('opens object details without interpreting the name as a URL', async () => {
  const user = userEvent.setup();
  renderStore();
  await user.click(await screen.findByText('report#2?x%23'));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith(`${objects}/report%232%3Fx%2523`));
});

it('downloads the escaped object with its original filename', async () => {
  const user = userEvent.setup();
  renderStore();
  await user.click(await screen.findByText('report#2?x%23'));
  const link = await screen.findByRole('link', { name: /download/i });
  expect(link).toHaveAttribute('href', `/api${objects}/report%232%3Fx%2523/download`);
  expect(link).toHaveAttribute('download', 'report#2?x%23');
});

it.each([
  [404, 'Could not find object'],
  [403, 'You do not have access to object'],
  [502, 'Could not load object'],
])('distinguishes missing objects from failed reads for HTTP %i', async (status, message) => {
  renderStore();
  await screen.findByText('report#2?x%23');
  vi.mocked(apiClient.get).mockRejectedValueOnce({ isAxiosError: true, response: { status } });
  await userEvent.click(screen.getByText('report#2?x%23'));
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByRole('link', { name: /download/i })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to list' })).toHaveAttribute('href', '/objectstore/buckets/assets');
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('link', { name: /Download/ })).toBeVisible();
});

it('fetches the created bucket even while the initial list is pending', async () => {
  const user = userEvent.setup();
  vi.mocked(apiClient.get).mockImplementationOnce(() => new Promise(() => {}));
  renderStore('/objectstore/buckets');
  await user.click(screen.getByRole('button', { name: 'Create Bucket' }));
  await user.type(screen.getByLabelText(/Bucket Name/), 'assets');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('link', { name: 'assets' })).toBeVisible();
  expect(apiClient.get).toHaveBeenCalledTimes(2);
});

it('validates bucket limits and clears optional settings after a successful creation', async () => {
  const user = userEvent.setup();
  renderStore('/objectstore/buckets');
  const open = await screen.findByRole('button', { name: 'Create Bucket' });
  await user.click(open);
  await user.type(screen.getByLabelText(/Bucket Name/), 'reports');
  await user.type(screen.getByLabelText('Description'), 'For finance');
  const limit = screen.getByLabelText(/Max Size/);
  const create = screen.getByRole('button', { name: 'Create' });
  await user.type(limit, '0');
  expect(create).toBeDisabled();
  await user.clear(limit);
  await user.type(limit, '2048');
  await user.click(create);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(apiClient.post).toHaveBeenCalledWith(buckets, {
    bucketName: 'reports', description: 'For finance', maxBucketSize: 2048,
  });

  await user.click(open);
  expect(screen.getByLabelText(/Bucket Name/)).toHaveValue('');
  await user.type(screen.getByLabelText(/Bucket Name/), 'archive');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenLastCalledWith(buckets, {
    bucketName: 'archive', description: undefined, maxBucketSize: undefined,
  }));
});
