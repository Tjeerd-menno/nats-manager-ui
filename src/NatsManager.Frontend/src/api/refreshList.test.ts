import { act, renderHook, waitFor } from '@testing-library/react';
import { useCreateStream, useStreams } from '../features/jetstream/hooks/useJetStream';
import { useCreateKvBucket, useKvBuckets, useKvKeys, usePutKvKey } from '../features/kv/hooks/useKv';
import { useCreateObjectBucket, useObjectBuckets, useObjects, useUploadObject } from '../features/objectstore/hooks/useObjectStore';
import { getIndexedResources } from '../read-model/collections/resource-index.collection';
import { createQueryWrapper } from '../test-utils';
import { apiClient } from './client';

afterEach(() => vi.restoreAllMocks());

it.each([
  {
    label: 'KV bucket',
    item: { bucketName: 'config' },
    useSubject() {
      const list = useKvBuckets('dev');
      const create = useCreateKvBucket('dev');
      return { list, write: () => create.mutateAsync({ bucketName: 'config' }) };
    },
  },
  {
    label: 'filtered KV key',
    item: { key: 'app.name', value: 'sample' },
    useSubject() {
      const list = useKvKeys('dev', 'config', 'app');
      const put = usePutKvKey('dev', 'config');
      return { list, write: () => put.mutateAsync({ key: 'app.name', value: 'sample' }) };
    },
  },
  {
    label: 'Object Store bucket',
    item: { bucketName: 'assets' },
    useSubject() {
      const list = useObjectBuckets('dev');
      const create = useCreateObjectBucket('dev');
      return { list, write: () => create.mutateAsync({ bucketName: 'assets' }) };
    },
  },
  {
    label: 'uploaded object',
    item: { name: 'logo.svg' },
    useSubject() {
      const list = useObjects('dev', 'assets');
      const upload = useUploadObject('dev', 'assets');
      return { list, write: () => upload.mutateAsync({ objectName: 'logo.svg', file: new File(['svg'], 'logo.svg') }) };
    },
  },
  {
    label: 'JetStream stream',
    item: { name: 'ORDERS', subjects: ['orders.*'] },
    useSubject() {
      const list = useStreams('dev', { page: 1 });
      const create = useCreateStream('dev');
      return { list, write: () => create.mutateAsync({ name: 'ORDERS', subjects: ['orders.*'] }) };
    },
  },
])('refreshes the $label list when a write beats the initial GET', async ({ item, useSubject }) => {
  const { wrapper } = createQueryWrapper();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const existing = { name: 'INVOICES', subjects: ['invoices.*'] };
  const initial = 'subjects' in item ? [{ ...existing, description: 'old' }] : [];
  const updated = 'subjects' in item ? [{ ...existing, description: 'current' }, item] : [item];
  const get = vi.spyOn(apiClient, 'get')
    .mockImplementationOnce(async () => {
      await pending;
      return { data: { items: initial } };
    })
    .mockResolvedValue({ data: { items: updated } });
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: null });
  vi.spyOn(apiClient, 'put').mockResolvedValue({ data: { revision: 1 } });

  const { result } = renderHook(() => useSubject(), { wrapper });
  expect(get).toHaveBeenCalledTimes(1);

  const write = result.current.write();
  try {
    await waitFor(() => expect(result.current.list.data?.items).toEqual(updated));
  } finally {
    await act(async () => {
      release();
      await write;
    });
  }

  expect(result.current.list.data?.items).toEqual(updated);
  if ('subjects' in item) {
    expect(getIndexedResources().find(row => row.name === 'INVOICES')?.description).toBe('current');
  }
});
