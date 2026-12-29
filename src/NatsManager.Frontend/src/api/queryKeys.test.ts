import { QueryClient } from '@tanstack/react-query';
import { queryKeys as keys } from './queryKeys';

it('keeps partially selected routes from reading cached details and filtered lists', () => {
  const client = new QueryClient();
  const pairs = [
    [keys.environmentList(), keys.environmentList({ page: 2 })],
    [keys.environmentDetail(), keys.environmentDetail('dev')],
    [keys.streamDetail('dev'), keys.streamDetail('dev', 'orders')],
    [keys.consumerDetail('dev'), keys.consumerDetail('dev', 'orders', 'worker')],
    [keys.kvBucket('dev'), keys.kvBucket('dev', 'config')],
    [keys.kvKeys('dev'), keys.kvKeys('dev', 'config', 'timeout')],
    [keys.kvKey('dev'), keys.kvKey('dev', 'config', 'timeout')],
    [keys.kvKeyHistory('dev'), keys.kvKeyHistory('dev', 'config', 'timeout')],
    [keys.objects('dev'), keys.objects('dev', 'images')],
    [keys.objectInfo('dev'), keys.objectInfo('dev', 'images', 'banner.png')],
    [keys.userRoles(), keys.userRoles('operator')],
  ] as const;

  pairs.forEach(([, selected], index) => client.setQueryData(selected, index));
  pairs.forEach(([pending, selected], index) => {
    expect(client.getQueryData(pending)).toBeUndefined();
    expect(client.getQueryData(selected)).toBe(index);
  });
});

it('isolates consumers by environment and parent stream even when their names match', () => {
  const client = new QueryClient();
  client.setQueryData(keys.consumerDetail('dev', 'orders', 'worker'), 'dev orders');
  client.setQueryData(keys.consumerDetail('prod', 'orders', 'worker'), 'prod orders');
  client.setQueryData(keys.consumerDetail('dev', 'returns', 'worker'), 'dev returns');

  expect(client.getQueryData(keys.consumerDetail('dev', 'orders', 'worker'))).toBe('dev orders');
  expect(client.getQueryData(keys.consumerDetail('dev', 'orders'))).toBeUndefined();
});
